import * as vscode from 'vscode';
import { AbstractMessageReader, AbstractMessageWriter, type DataCallback, type Message } from 'vscode-jsonrpc/browser';
import { BaseLanguageClient, type LanguageClientOptions, type MessageTransports } from 'vscode-languageclient/browser';
import { type BackendConfig } from './state';

/** Language client that runs qlue-ls WASM inline using a custom message transport.
 * Using the /browser subpackages works in both Node.js and browser environments
 * since we provide our own transport (no Node streams / child processes needed). */
export class WasmLanguageClient extends BaseLanguageClient {
  private readonly _createTransports: () => Promise<MessageTransports>;

  constructor(
    id: string,
    name: string,
    clientOptions: LanguageClientOptions,
    createTransports: () => Promise<MessageTransports>,
  ) {
    super(id, name, clientOptions);
    this._createTransports = createTransports;
  }

  protected createMessageTransports(_encoding: string): Promise<MessageTransports> {
    return this._createTransports();
  }

  override error(message: string, data?: unknown, showNotification: boolean | 'force' = true): void {
    // The client displays only the summary in notifications; keep the original error as log data.
    const request = /^Request (textDocument\/hover|textDocument\/completion|completionItem\/resolve) failed\.$/.exec(
      message,
    );
    if (request) {
      const feature = request[1] === 'textDocument/hover' ? 'hover' : 'completion';
      const detail = data instanceof Error ? data.message : String(data ?? 'Unknown error');
      // The first two are expected states hit on every hover or keystroke, not failures: log them without notification
      if (detail === 'Hover is currently only supported for Query operations') {
        message = 'SPARQL hover is not supported in UPDATE operations such as DELETE/INSERT by Qlue-ls.';
        showNotification = false;
      } else if (/could not determine backend/i.test(detail)) {
        message = `SPARQL ${feature}: no endpoint could be resolved for this location. Add a "#+ endpoint: <url>" comment, configure endpoint.txt, or select an endpoint in the query panel and execute the query.`;
        showNotification = false;
      } else if (/^(hover|completion) query failed\.?$/i.test(detail)) {
        message = `SPARQL ${feature}: the endpoint lookup query failed. The server did not provide a more specific cause. Check the endpoint URL and availability; see the language server output for details.`;
      } else {
        message = `SPARQL ${feature} failed: ${detail}`;
      }
    }
    super.error(message, data, showNotification);
  }
}

export class SparqlLanguageServer {
  private _client: WasmLanguageClient | undefined;
  private _ready = false;
  private _pending: { endpoint: string; config: BackendConfig } | undefined;
  /** Serialized config of each backend the server already knows, by endpoint URL. */
  private _registered = new Map<string, string>();
  /** Endpoint the server currently uses as default backend. */
  private _active: string | undefined;

  /** Initialise the WASM module and start the LSP client. */
  async start(context: vscode.ExtensionContext): Promise<void> {
    const reader = new WasmMessageReader();
    const writer = new WasmMessageWriter();

    const createTransports = async (): Promise<MessageTransports> => {
      // WASM output → vscode-languageclient
      const serverOutputWritable = new WritableStream({
        write(chunk: unknown) {
          reader.receive(chunk);
        },
        close() {
          reader.reportClose();
        },
      });

      // vscode-languageclient → WASM input
      let enqueueToWasm!: (str: string) => void;
      const serverInputReadable = new ReadableStream<string>({
        start(controller) {
          enqueueToWasm = (str) => controller.enqueue(str);
        },
      });
      writer.setEnqueue((str) => enqueueToWasm(str));

      const wasmUri = vscode.Uri.joinPath(context.extensionUri, 'dist', 'qlue_ls_bg.wasm');
      const wasmBuffer = await vscode.workspace.fs.readFile(wasmUri);

      const qlueModule = await import('qlue-ls');
      qlueModule.initSync({ module: wasmBuffer });

      const server = qlueModule.init_language_server(serverOutputWritable.getWriter());
      qlueModule.listen(server, serverInputReadable.getReader()).catch((err: unknown) => {
        if (String(err).includes('reader cancelled')) {
          return;
        }
        vscode.window.showErrorMessage(`SPARQL Qlue: listen error: ${err}`);
        console.error('qlue-ls listen error:', err);
      });

      return { reader, writer };
    };

    this._client = new WasmLanguageClient(
      'sparql-qlue',
      'SPARQL Qlue Language Server',
      {
        documentSelector: [{ language: 'sparql' }],
        middleware: {
          // The client has already reported failures; return no result to the editor.
          provideCompletionItem: async (document, position, context, token, next) => {
            try {
              const result = await next(document, position, context, token);
              if (!result) {
                return result;
              }
              const items = Array.isArray(result) ? result : result.items;
              for (const item of items) {
                if (typeof item.label === 'object' && item.label.detail && !item.label.detail.startsWith(' ')) {
                  // Add a space between prefixed IRI and label
                  item.label.detail = ' ' + item.label.detail;
                }
              }
              return result;
            } catch {
              return null;
            }
          },
          provideHover: async (document, position, token, next) => {
            try {
              return await next(document, position, token);
            } catch {
              return null;
            }
          },
        },
      },
      createTransports,
    );
    await this._client.start();
    context.subscriptions.push(this._client);
    this._ready = true;
    if (this._pending) {
      const { endpoint, config } = this._pending;
      this._pending = undefined;
      await this.useBackend(endpoint, config);
    }
  }

  // /** Returns the underlying LanguageClient. Throws if called before start(). */
  // getClient(): LanguageClient {
  //   if (!this._client) {
  //     throw new Error('Language server has not been started yet.');
  //   }
  //   return this._client;
  // }

  /** Stop the language server. */
  stop(): Promise<void> | undefined {
    return this._client?.stop();
  }

  /** Register an endpoint as the active backend for the language server.
   * @param endpoint SPARQL endpoint URL
   * @param config   Optional prefix map and completion queries for the backend.
   */
  async useBackend(endpoint: string, config: BackendConfig): Promise<void> {
    if (!this._ready) {
      // Queue the call, will be flushed once start() completes
      this._pending = { endpoint, config };
      return;
    }
    if (!this._client) {
      return;
    }
    // Called on every editor switch, document edit and query execution:
    // only talk to the server when the backend config or the active endpoint changed
    const serialized = JSON.stringify([config.engine, config.prefixMap, config.queries]);
    if (this._registered.get(endpoint) !== serialized) {
      // A request since qlue-ls 3.11.1: rejects if the prefix map or query templates fail to load
      await this._client.sendRequest('qlueLs/addBackend', {
        name: endpoint,
        url: endpoint,
        default: true,
        engine: config.engine,
        prefixMap: config.prefixMap,
        queries: config.queries,
      });
      this._registered.set(endpoint, serialized);
    } else if (this._active === endpoint) {
      return;
    }
    await this._client.sendNotification('qlueLs/updateDefaultBackend', { backendName: endpoint });
    this._active = endpoint;
  }

  /** Push updated settings to the language server. */
  async updateSettings(settings: Record<string, unknown>): Promise<void> {
    if (!this._client) {
      return;
    }
    await this._client.sendNotification('qlueLs/changeSettings', settings);
  }

  // NOTE: all available commands at https://github.com/qlever-dev/qlue-ls https://github.com/qlever-dev/qlue-ls/blob/main/docs/docs/07_lsp_extensions.md
  // qlueLs/listBackends
}

class WasmMessageReader extends AbstractMessageReader {
  private _callback: DataCallback | undefined;

  listen(callback: DataCallback): { dispose: () => void } {
    this._callback = callback;
    return {
      dispose: () => {
        this._callback = undefined;
      },
    };
  }

  receive(chunk: unknown): void {
    if (!this._callback) {
      return;
    }
    try {
      this._callback(JSON.parse(typeof chunk === 'string' ? chunk : String(chunk)) as Message);
    } catch {
      // malformed JSON from WASM — ignore
    }
  }

  reportClose(): void {
    this.fireClose();
  }
}

class WasmMessageWriter extends AbstractMessageWriter {
  private _enqueue: ((str: string) => void) | undefined;

  setEnqueue(fn: (str: string) => void): void {
    this._enqueue = fn;
  }

  write(msg: Message): Promise<void> {
    this._enqueue?.(JSON.stringify(msg));
    return Promise.resolve();
  }

  end(): void {}
}
