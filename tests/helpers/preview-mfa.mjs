import { fixtureCode } from '../../src/admin/mfa-preview/state.ts'

export async function completePreviewMfa({ expect, evaluate, clickText, field }) {
  await expect(`!!document.querySelector('.security-preview, .admin.app-shell')`)
  if (!await evaluate(`!!document.querySelector('.security-preview')`)) return
  if (!await evaluate(`!!document.querySelector('.security-code-form')`)) {
    const start = await evaluate(`Array.from(document.querySelectorAll('.security-card button')).find(button =>
      ['Start authenticator setup', 'Start verification'].includes(button.textContent))?.textContent`)
    if (!start) throw new Error('The selected fixture cannot start an MFA challenge.')
    await clickText('.security-card button', start)
  }
  await field('.security-code-form input', fixtureCode)
  await clickText('.security-code-form button', 'Verify code')
  await expect(`!!document.querySelector('.admin.app-shell') && !document.querySelector('.security-preview')`)
}
