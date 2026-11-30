import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Cheque, ChequeInput, Party } from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';

export interface ChequeFilter {
  q?: string;
  from?: string;
  to?: string;
  status?: Cheque['status'] | '';
  importId?: number | null;
  page?: number;
}

export interface SaveResult {
  cheque: Cheque;
  /** True when another cheque in the register already has this cheque number. */
  duplicateChequeNo: boolean;
}

@Injectable({ providedIn: 'root' })
export class ChequesApi {
  private readonly http = inject(HttpClient);

  list(filter: ChequeFilter = {}): Promise<{ items: Cheque[]; total: number }> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filter)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return firstValueFrom(this.http.get<{ items: Cheque[]; total: number }>('/api/cheques', { params }));
  }

  get(id: number): Promise<Cheque> {
    return firstValueFrom(this.http.get<Cheque>(`/api/cheques/${id}`));
  }

  create(input: ChequeInput): Promise<SaveResult> {
    return firstValueFrom(this.http.post<SaveResult>('/api/cheques', input));
  }

  update(id: number, input: ChequeInput): Promise<SaveResult> {
    return firstValueFrom(this.http.put<SaveResult>(`/api/cheques/${id}`, input));
  }

  remove(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/cheques/${id}`));
  }

  cancel(id: number): Promise<Cheque> {
    return firstValueFrom(this.http.post<Cheque>(`/api/cheques/${id}/cancel`, {}));
  }

  markPrinted(ids: number[]): Promise<Cheque[]> {
    return firstValueFrom(this.http.post<Cheque[]>('/api/cheques/printed', { ids }));
  }

  purposes(): Promise<string[]> {
    return firstValueFrom(this.http.get<string[]>('/api/cheques/purposes'));
  }

  parties(q: string): Promise<Party[]> {
    return firstValueFrom(this.http.get<Party[]>('/api/parties', { params: new HttpParams().set('q', q) }));
  }
}
