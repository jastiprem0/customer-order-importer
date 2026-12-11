import { ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';

export function runSqlCommand<T>(script: string, payload: unknown, args: string[] = []): Promise<T> {
  const scriptPath = resolve(__dirname, '../sql', script);
  return new Promise((resolveResult, reject) => {
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-File', scriptPath, ...args],
      { encoding: 'utf8', timeout: 20000, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        if (error) {
          reject(new ServiceUnavailableException('The SQL Server operation failed.'));
          return;
        }
        try {
          resolveResult(JSON.parse(stdout));
        } catch {
          reject(new ServiceUnavailableException('SQL Server returned an invalid response.'));
        }
      },
    );
    child.stdin?.on('error', (error) => reject(
      new ServiceUnavailableException('Could not send data to SQL Server.', { cause: error }),
    ));
    child.stdin?.end(JSON.stringify(payload), 'utf8');
  });
}
