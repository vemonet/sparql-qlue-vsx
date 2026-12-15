import * as assert from 'assert';
import * as vscode from 'vscode';
import { BaseLanguageClient } from 'vscode-languageclient/browser';
import {
  HoverRequest,
  CompletionRequest,
  CompletionResolveRequest,
  DocumentFormattingRequest,
  ResponseError,
  LSPErrorCodes,
} from 'vscode-languageserver-protocol';
import { SparqlLanguageServer, WasmLanguageClient } from '../languageServer';

suite('Language client passive request failures', () => {
  let client: WasmLanguageClient;
  let reports: Array<{ message: string; error: unknown; showNotification: boolean | 'force' | undefined }>;
  let originalError: typeof BaseLanguageClient.prototype.error;

  setup(() => {
    reports = [];
    client = new WasmLanguageClient('test-passive-errors', 'Test passive errors', {}, async () => {
      throw new Error('These tests do not start a server');
    });
    originalError = BaseLanguageClient.prototype.error;
    BaseLanguageClient.prototype.error = (message, error, showNotification) => {
      reports.push({ message, error, showNotification });
    };
  });

  teardown(() => {
    BaseLanguageClient.prototype.error = originalError;
  });

  // Server message, explanation shown instead, and whether it raises a notification
  for (const [message, explanation, notified] of [
    ['Hover is currently only supported for Query operations', 'not supported in UPDATE operations', false],
    ['Could not determine backend for hover location', 'no endpoint could be resolved', false],
    ['hover query failed', 'server did not provide a more specific cause', true],
    ['HTTP 503 Service Unavailable', 'HTTP 503 Service Unavailable', true],
  ] as const) {
    test(`explains the failure and preserves the original error: ${message}`, () => {
      const error = new ResponseError(-32001, message);
      assert.throws(
        () => client.handleFailedRequest(HoverRequest.type, undefined, error, null),
        (e) => e === error,
      );
      assert.strictEqual(reports.length, 1);
      assert.ok(reports[0].message.includes(explanation), reports[0].message);
      assert.strictEqual(reports[0].error, error);
      assert.strictEqual(reports[0].showNotification, notified);
    });
  }

  for (const type of [CompletionRequest.type, CompletionResolveRequest.type]) {
    test(`explains and notifies for ${type.method}`, () => {
      const error = new ResponseError(-32001, 'completion query failed');
      assert.throws(() => client.handleFailedRequest(type, undefined, error, null));
      assert.ok(reports[0].message.startsWith('SPARQL completion:'));
      assert.strictEqual(reports[0].showNotification, true);
    });
  }

  test('retains notifications for other requests', () => {
    const error = new ResponseError(-32001, 'formatting failed');
    assert.throws(() => client.handleFailedRequest(DocumentFormattingRequest.type, undefined, error, null));
    assert.strictEqual(reports[0].showNotification, true);
    assert.strictEqual(reports[0].message, 'Request textDocument/formatting failed.');
  });

  test('preserves cancellation handling without logging', () => {
    const source = new vscode.CancellationTokenSource();
    source.cancel();
    const error = new ResponseError(LSPErrorCodes.RequestCancelled, 'cancelled');
    assert.strictEqual(client.handleFailedRequest(HoverRequest.type, source.token, error, null), null);
    assert.deepStrictEqual(reports, []);
    source.dispose();
  });
});

suite('Language server backend registration', () => {
  let sent: string[];
  let server: SparqlLanguageServer;
  const config = { prefixMap: { rdfs: 'http://www.w3.org/2000/01/rdf-schema#' }, queries: { hover: 'SELECT 1' } };

  setup(() => {
    sent = [];
    server = new SparqlLanguageServer();
    // Replace the client by a recorder, and mark the server as started
    Object.assign(server, {
      _ready: true,
      _client: {
        sendRequest: async (method: string) => sent.push(method),
        sendNotification: async (method: string) => sent.push(method),
      },
    });
  });

  test('registers a backend once while its config is unchanged', async () => {
    await server.useBackend('https://a.example/sparql', config);
    await server.useBackend('https://a.example/sparql', { ...config });
    assert.deepStrictEqual(sent, ['qlueLs/addBackend', 'qlueLs/updateDefaultBackend']);
  });

  test('registers again when the config changes', async () => {
    await server.useBackend('https://a.example/sparql', config);
    await server.useBackend('https://a.example/sparql', { ...config, queries: { hover: 'SELECT 2' } });
    assert.strictEqual(sent.filter((m) => m === 'qlueLs/addBackend').length, 2);
  });

  test('only switches the default backend when going back to a known endpoint', async () => {
    await server.useBackend('https://a.example/sparql', config);
    await server.useBackend('https://b.example/sparql', config);
    sent = [];
    await server.useBackend('https://a.example/sparql', config);
    assert.deepStrictEqual(sent, ['qlueLs/updateDefaultBackend']);
  });
});
