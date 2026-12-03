import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useConfirmation } from '../src/components/common/useConfirmation';
import { Modal } from '../src/components/common/Modal';

function Harness({ nested = false, replace = false }) {
  const { confirm, confirmationDialog } = useConfirmation();
  const [replacement, setReplacement] = useState(false);
  const action = <button onClick={async () => {
    const result = await confirm({ title: 'Deactivate sample?', description: 'Keep existing entries.', action: 'Deactivate account' });
    if (result && replace) setReplacement(true);
  }}>Account action</button>;
  return <>{nested ? <Modal isOpen onClose={() => {}} title="Manage account">{action}</Modal> : action}
    {confirmationDialog}{replacement && <Modal isOpen onClose={() => {}} title="Next action"><input aria-label="Next action detail" /></Modal>}</>;
}
describe('programmatic confirmation focus', () => {
  it('returns Cancel to the exact action that opened the confirmation', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Account action' });
    trigger.focus(); fireEvent.click(trigger);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });
  it('returns Escape to the initiating control inside its parent dialog', async () => {
    render(<Harness nested />);
    const trigger = screen.getByRole('button', { name: 'Account action' });
    trigger.focus(); fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.getByRole('dialog', { name: 'Manage account' })).toBeInTheDocument();
  });
  it('keeps focus in a replacement dialog after confirmation', async () => {
    render(<Harness replace />);
    const trigger = screen.getByRole('button', { name: 'Account action' });
    trigger.focus(); fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate account' }));
    const field = await screen.findByRole('textbox', { name: 'Next action detail' });
    await waitFor(() => expect(field).toHaveFocus());
  });
});
