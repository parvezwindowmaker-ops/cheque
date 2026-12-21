import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReportsPage } from './reports-page';

describe('ReportsPage', () => {
  let fixture: ComponentFixture<ReportsPage>;
  let server: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ReportsPage);
    fixture.detectChanges();
    server.expectOne((r) => r.url === '/api/reports/by-party').flush({
      rows: [
        { partyName: 'Rajesh Collection', totalPaise: 404694800, count: 2 },
        { partyName: 'Manoj Singh', totalPaise: 4500000, count: 1 },
      ],
      totalPaise: 409194800, count: 3,
    });
    await settle();
  });

  it('lists each party with its total and number of cheques', () => {
    const rows = Array.from(el().querySelectorAll('tbody tr')).map((r) => r.textContent ?? '');
    expect(rows[0]).toContain('Rajesh Collection');
    expect(rows[0]).toContain('40,46,948');
    expect(el().querySelector('tfoot')!.textContent).toContain('40,91,948');
    expect(el().querySelector('tfoot')!.textContent).toContain('3');
  });

  it('shows twelve monthly totals from the chosen month', async () => {
    el().querySelector<HTMLButtonElement>('[data-test="tab-month"]')!.click();
    await settle();
    const req = server.expectOne((r) => r.url === '/api/reports/by-month');
    expect(req.request.params.get('month')).toBe(String(new Date().getMonth() + 1));
    expect(req.request.params.get('year')).toBe(String(new Date().getFullYear()));
    req.flush({
      months: Array.from({ length: 12 }, (_, n) => ({ month: `2026-${String(n + 1).padStart(2, '0')}`, totalPaise: n === 0 ? 404694800 : 0 })),
      totalPaise: 404694800,
    });
    await settle();
    const rows = Array.from(el().querySelectorAll('tbody tr')).map((r) => r.textContent ?? '');
    expect(rows).toHaveLength(12);
    expect(rows[0]).toContain('Jan 2026');
    expect(rows[0]).toContain('40,46,948');
  });

  it('offers an Export Excel download link that follows the selected date range', async () => {
    const link = () => el().querySelector<HTMLAnchorElement>('[data-test="export-excel"]')!;
    expect(link().getAttribute('href')).toBe('/api/reports/printed-cheques.xlsx');
    const [from, to] = Array.from(el().querySelectorAll<HTMLInputElement>('input[type="date"]'));
    from.value = '2026-01-01';
    from.dispatchEvent(new Event('change'));
    to.value = '2026-01-31';
    to.dispatchEvent(new Event('change'));
    await settle();
    expect(link().getAttribute('href')).toBe('/api/reports/printed-cheques.xlsx?from=2026-01-01&to=2026-01-31');
  });
});
