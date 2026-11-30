import type { ImportError } from '@chequeleaf/shared';

const TEXT: Record<ImportError, string> = {
  missing_name: 'Name is missing',
  bad_amount: 'Amount is not valid',
  bad_date: 'Date could not be read',
  bad_cheque_no: 'Cheque number must be six digits',
  bad_crossing: 'Cheque type must be A/c Payee or No',
  bad_account_type: 'A/c type is not one of Saving, Current, OD, CC, Loan',
  too_long: 'Some text is too long for the register',
};

/** Why a row of an uploaded list will be skipped, in plain words. */
export function errorText(e: ImportError): string {
  return TEXT[e];
}
