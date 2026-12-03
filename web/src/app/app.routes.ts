import { Routes } from '@angular/router';
import { authGuard, loginGuard } from './core/auth-guard';
import { unsavedGuard } from './layouts/unsaved-guard';

export const routes: Routes = [
  { path: 'setup', title: 'Create account · ChequeLeaf', loadComponent: () => import('./auth/setup').then((m) => m.Setup) },
  {
    path: 'login', title: 'Log in · ChequeLeaf', canActivate: [loginGuard],
    loadComponent: () => import('./auth/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'register' },
      { path: 'register', title: 'Register · ChequeLeaf', loadComponent: () => import('./register/register-page').then((m) => m.RegisterPage) },
      {
        path: 'print', title: 'Print cheques · ChequeLeaf', canDeactivate: [unsavedGuard],
        loadComponent: () => import('./print/print-screen').then((m) => m.PrintScreen),
      },
      { path: 'upload', title: 'Upload a list · ChequeLeaf', loadComponent: () => import('./upload/upload-page').then((m) => m.UploadPage) },
      { path: 'layouts', title: 'Cheque layouts · ChequeLeaf', loadComponent: () => import('./layouts/layout-list').then((m) => m.LayoutList) },
      {
        path: 'layouts/:id', title: 'Cheque layout · ChequeLeaf', canDeactivate: [unsavedGuard],
        loadComponent: () => import('./layouts/layout-editor').then((m) => m.LayoutEditor),
      },
      { path: 'reports', title: 'Reports · ChequeLeaf', loadComponent: () => import('./reports/reports-page').then((m) => m.ReportsPage) },
      { path: 'settings', title: 'Settings · ChequeLeaf', loadComponent: () => import('./settings/settings-page').then((m) => m.SettingsPage) },
      {
        path: 'change-password', title: 'Change password · ChequeLeaf',
        loadComponent: () => import('./auth/change-password').then((m) => m.ChangePassword),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
