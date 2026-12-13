import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AccountingApp from './accounting/AccountingApp';
import './accounting/base.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode><AccountingApp /></StrictMode>,
);
