import { unsavedGuard } from './unsaved-guard';

describe('unsavedGuard', () => {
  const run = (dirty: boolean) =>
    (unsavedGuard as unknown as (c: { hasUnsavedChanges(): boolean }) => boolean)({ hasUnsavedChanges: () => dirty });

  afterEach(() => vi.restoreAllMocks());

  it('lets the user leave when nothing is unsaved', () => {
    const ask = vi.spyOn(window, 'confirm');
    expect(run(false)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks before leaving with unsaved changes, and stays on No', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(run(true)).toBe(false);
  });

  it('leaves when the user says the changes can go', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    expect(run(true)).toBe(true);
  });
});
