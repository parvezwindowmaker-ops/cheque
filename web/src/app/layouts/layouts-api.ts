import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Layout } from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';

export type Side = 'front' | 'back';

@Injectable({ providedIn: 'root' })
export class LayoutsApi {
  private readonly http = inject(HttpClient);

  list(): Promise<Layout[]> {
    return firstValueFrom(this.http.get<Layout[]>('/api/layouts'));
  }

  get(id: number): Promise<Layout> {
    return firstValueFrom(this.http.get<Layout>(`/api/layouts/${id}`));
  }

  /** `template` is a ready-made layout to start from; without it the standard positions are used. */
  create(name: string, template = 'standard'): Promise<Layout> {
    const body = template === 'standard' ? { name } : { name, template };
    return firstValueFrom(this.http.post<Layout>('/api/layouts', body));
  }

  save(layout: Layout): Promise<Layout> {
    const { name, widthMm, heightMm, font, offsetXMm, offsetYMm, front, back, design } = layout;
    return firstValueFrom(
      this.http.put<Layout>(`/api/layouts/${layout.id}`, { name, widthMm, heightMm, font, offsetXMm, offsetYMm, front, back, design }),
    );
  }

  setDefault(id: number): Promise<Layout> {
    return firstValueFrom(this.http.post<Layout>(`/api/layouts/${id}/default`, {}));
  }

  remove(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/layouts/${id}`));
  }

  uploadImage(id: number, side: Side, picture: Blob): Promise<void> {
    const form = new FormData();
    form.append('file', picture, picture.type === 'image/png' ? 'cheque.png' : 'cheque.jpg');
    return firstValueFrom(this.http.put<void>(`/api/layouts/${id}/image/${side}`, form));
  }

  /** `stamp` changes after an upload so the browser shows the new picture. */
  imageUrl(id: number, side: Side, stamp = 0): string {
    return `/api/layouts/${id}/image/${side}?v=${stamp}`;
  }
}
