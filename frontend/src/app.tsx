import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ApiError, confirmImport, previewOrders, type Preview, type Receipt } from './api';

export function App() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [pending, setPending] = useState<'preview' | 'confirm' | null>(null);
  const [error, setError] = useState('');
  const [confirmationConflict, setConfirmationConflict] = useState(false);
  const [retryConfirmation, setRetryConfirmation] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const replacement = event.currentTarget.files?.[0];
    if (!replacement) return;
    event.currentTarget.value = '';
    activeRequest.current?.abort();
    activeRequest.current = null;
    setFile(replacement);
    setPreview(null);
    setReceipt(null);
    setPending(null);
    setError('');
    setConfirmationConflict(false);
    setRetryConfirmation(false);
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || preview || activeRequest.current) return;

    const request = new AbortController();
    activeRequest.current = request;
    setPending('preview');
    setError('');
    try {
      const result = await previewOrders(file, request.signal);
      if (activeRequest.current === request) setPreview(result);
    } catch (failure) {
      if (activeRequest.current === request) {
        setError(failure instanceof ApiError ? failure.message : 'Could not reach the importer. Try previewing again.');
      }
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        setPending(null);
      }
    }
  }

  const canConfirm = preview && preview.totalRows > 0 && preview.rowErrors.length === 0
    && !receipt && !confirmationConflict && !pending;

  async function handleConfirm() {
    if (!preview || !canConfirm || activeRequest.current) return;

    const request = new AbortController();
    activeRequest.current = request;
    setPending('confirm');
    setError('');
    try {
      const result = await confirmImport(preview.importId, request.signal);
      if (activeRequest.current === request) {
        setReceipt(result);
        setRetryConfirmation(false);
      }
    } catch (failure) {
      if (activeRequest.current !== request) return;
      if (failure instanceof ApiError && failure.status === 409) {
        setConfirmationConflict(true);
        setError(`${failure.message} Choose a corrected CSV to continue.`);
      } else if (failure instanceof ApiError && failure.status < 500) {
        setError(failure.message);
      } else {
        setRetryConfirmation(true);
        setError('Could not verify the confirmation. Retry to check the same import.');
      }
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        setPending(null);
      }
    }
  }

  return (
    <>
      <header className="masthead">
        <div className="shell">
          <h1>Customer Order Importer</h1>
          <p>Upload an orders CSV, review the results, and confirm the import.</p>
        </div>
      </header>
      <main className="shell workspace">
        <section className="card" aria-labelledby="upload-heading">
          <h2 id="upload-heading">Upload orders</h2>
          <p className="muted" id="csv-format">Required columns: <code>order_id</code>, <code>product_code</code>, <code>quantity</code></p>
          <form className="upload-form" onSubmit={handlePreview}>
            <div className="file-picker">
              <label className="file-button">
                Choose CSV
                <input type="file" accept=".csv,text/csv" aria-describedby="csv-format" onChange={selectFile} />
              </label>
              <span className="file-name">{file?.name ?? 'No file selected'}</span>
            </div>
            <button type="submit" disabled={!file || !!pending || !!preview}>
              {pending === 'preview' ? 'Previewing…' : 'Preview orders'}
            </button>
          </form>
        </section>

        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {preview && (
          <section className="card" aria-labelledby="preview-heading">
            <h2 id="preview-heading">Order preview</h2>
            <p className="muted filename">{preview.filename}</p>
            <dl className="summary" aria-label="Preview counts">
              <div><dt>Total rows</dt><dd>{preview.totalRows}</dd></div>
              <div className="ready"><dt>Ready rows</dt><dd>{preview.readyRows}</dd></div>
              <div className="corrections"><dt>Rows needing correction</dt><dd>{preview.rowsNeedingCorrection}</dd></div>
            </dl>

            {preview.rowErrors.length > 0 && (
              <div className="validation">
                <p className="notice notice-error">Correct these rows in your CSV, then choose the updated file and preview it again.</p>
                <div className="table-wrap">
                  <table aria-label="Row errors">
                    <thead><tr><th scope="col">Spreadsheet row</th><th scope="col">Field</th><th scope="col">Reason</th></tr></thead>
                    <tbody>
                      {preview.rowErrors.map(({ row, field, reason }) => (
                        <tr key={`${row}-${field}`}><td>{row}</td><td><code>{field}</code></td><td>{reason}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {preview.totalRows === 0 && <p className="muted">This CSV has no orders to confirm.</p>}
            {!receipt && (
              <div className="preview-actions">
                <button type="button" disabled={!canConfirm} onClick={handleConfirm}>
                  {pending === 'confirm' ? 'Confirming…' : retryConfirmation ? 'Retry confirmation' : 'Confirm import'}
                </button>
              </div>
            )}
          </section>
        )}

        {receipt && (
          <section className="card receipt" aria-labelledby="receipt-heading" aria-live="polite">
            <h2 id="receipt-heading">Import confirmed</h2>
            <dl>
              <div><dt>Orders created</dt><dd>{receipt.ordersCreated}</dd></div>
              <div><dt>Confirmation time</dt><dd><time dateTime={receipt.confirmedAt}>{new Date(receipt.confirmedAt).toLocaleString()}</time></dd></div>
              <div><dt>Import ID</dt><dd><code>{receipt.importId}</code></dd></div>
            </dl>
          </section>
        )}
      </main>
    </>
  );
}
