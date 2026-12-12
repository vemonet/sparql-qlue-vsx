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
import { WasmLanguageClient } from '../languageServer';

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

  for (const [message, explanation] of [
    ['Hover is currently only supported for Query operations', 'not supported in UPDATE operations'],
    ['Could not determine backend for hover location', 'no endpoint could be resolved'],
    ['hover query failed', 'server did not provide a more specific cause'],
    ['HTTP 503 Service Unavailable', 'HTTP 503 Service Unavailable'],
  ]) {
    test(`explains the failure and preserves the original error: ${message}`, () => {
      const error = new ResponseError(-32001, message);
      assert.throws(
        () => client.handleFailedRequest(HoverRequest.type, undefined, error, null),
        (e) => e === error,
      );
      assert.strictEqual(reports.length, 1);
      assert.ok(reports[0].message.includes(explanation), reports[0].message);
      assert.strictEqual(reports[0].error, error);
      assert.strictEqual(reports[0].showNotification, true);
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
