import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ChequeInput, ImportPreview, ImportSummary } from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ImportsApi {
  private readonly http = inject(HttpClient);

  readonly sampleUrl = '/api/imports/sample.csv';

  /** Sends the file to be read. Nothing is saved by this call. */
  preview(file: File): Promise<ImportPreview> {
    const form = new FormData();
    form.append('file', file, file.name);
    return firstValueFrom(this.http.post<ImportPreview>('/api/imports/preview', form));
  }

  confirm(fileName: string, layoutId: number | null, rows: ChequeInput[]): Promise<{ importId: number; added: number }> {
    return firstValueFrom(this.http.post<{ importId: number; added: number }>('/api/imports', { fileName, layoutId, rows }));
  }

  list(): Promise<ImportSummary[]> {
    return firstValueFrom(this.http.get<ImportSummary[]>('/api/imports'));
  }

  removeUnprinted(id: number): Promise<{ removed: number }> {
    return firstValueFrom(this.http.delete<{ removed: number }>(`/api/imports/${id}/unprinted`));
  }
}
