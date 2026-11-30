import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { Layout } from '@chequeleaf/shared';
import { errorMessage } from '../core/errors';
import { LayoutsApi } from './layouts-api';

@Component({
  selector: 'cl-layout-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="page-head"><h1>Cheque layouts</h1></div>
    <p class="muted">A layout tells ChequeLeaf where each detail goes on one kind of cheque leaf. Set one up for each bank or account you issue cheques from.</p>
    @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }

    <form class="card row" (ngSubmit)="add()" style="margin: 16px 0">
      <label class="field grow"><span>Name of the new layout</span>
        <input type="text" [formControl]="name" placeholder="For example: HDFC current account" maxlength="60" />
      </label>
      <button class="btn btn-primary" type="submit" [disabled]="name.invalid || busy()" style="align-self: flex-end">Add layout</button>
    </form>

    <div class="table-wrap">
      @if (layouts().length === 0) {
        <div class="empty">No layouts yet. Add one above, then upload a picture of your cheque.</div>
      } @else {
        <table class="data">
          <thead><tr><th>Name</th><th>Leaf size</th><th>Picture</th><th></th></tr></thead>
          <tbody>
            @for (l of layouts(); track l.id) {
              <tr>
                <td><a [routerLink]="['/layouts', l.id]">{{ l.name }}</a>
                  @if (l.isDefault) { <span class="badge badge-ok">Default</span> }
                </td>
                <td class="mono">{{ l.widthMm }} × {{ l.heightMm }} mm</td>
                <td>{{ l.hasFrontImage ? 'Uploaded' : 'Not uploaded' }}</td>
                <td><div class="row row-end">
                  <a class="btn btn-small" [routerLink]="['/layouts', l.id]">Open</a>
                  @if (!l.isDefault) {
                    <button class="btn btn-small" type="button" (click)="makeDefault(l)">Make default</button>
                  }
                  <button class="btn btn-small btn-danger" type="button" (click)="remove(l)">Delete</button>
                </div></td>
              </tr>
            }
          </tbody>
        </table>
      }
    </div>
  `,
})
export class LayoutList implements OnInit {
  private readonly api = inject(LayoutsApi);
  private readonly router = inject(Router);

  protected readonly layouts = signal<Layout[]>([]);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly name = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] });

  ngOnInit(): void {
    void this.reload();
  }

  private async reload(): Promise<void> {
    try {
      this.layouts.set(await this.api.list());
    } catch (err) {
      this.error.set(errorMessage(err));
    }
  }

  protected async add(): Promise<void> {
    if (this.name.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const created = await this.api.create(this.name.value.trim());
      await this.router.navigate(['/layouts', created.id]);
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async makeDefault(layout: Layout): Promise<void> {
    await this.act(() => this.api.setDefault(layout.id));
  }

  protected async remove(layout: Layout): Promise<void> {
    if (!confirm(`Delete the layout "${layout.name}"? Its cheque picture is deleted too.`)) return;
    await this.act(() => this.api.remove(layout.id));
  }

  private async act(work: () => Promise<unknown>): Promise<void> {
    this.error.set('');
    try {
      await work();
    } catch (err) {
      this.error.set(errorMessage(err)); // for example: the layout is still used by cheques
    }
    await this.reload();
  }
}
