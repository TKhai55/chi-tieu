import { describe, expect, it } from 'vitest';
import {
  addRecovery,
  createVault,
  isStrongPassword,
  newRecoveryCode,
  openVault,
  passwordChecks,
  recoverVault,
  rewrapVault,
  seal,
  unseal,
  WrongPasswordError,
  WrongRecoveryCodeError,
} from './vault';

// Few iterations: the tests check the logic, not the strength.
const FAST = 1000;

describe('vault', () => {
  it('seals data that only the right password opens', async () => {
    const { doc, key } = await createVault('mật khẩu dài', FAST);
    const sealed = await seal(key, { amount: 50_000, note: 'Bún bò' });
    expect(sealed).not.toContain('Bún');
    const reopened = await openVault(doc, 'mật khẩu dài');
    expect(await unseal(reopened, sealed)).toEqual({ amount: 50_000, note: 'Bún bò' });
    await expect(openVault(doc, 'sai rồi')).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it('changes the password without changing the data key', async () => {
    const { doc, key } = await createVault('cũ cũ cũ cũ', FAST);
    const sealed = await seal(key, [1, 2, 3]);
    const next = await rewrapVault(doc, 'cũ cũ cũ cũ', 'mới mới mới');
    expect(next.id).toBe(doc.id);
    expect(await unseal(await openVault(next, 'mới mới mới'), sealed)).toEqual([1, 2, 3]);
    await expect(openVault(next, 'cũ cũ cũ cũ')).rejects.toBeInstanceOf(WrongPasswordError);
    await expect(rewrapVault(doc, 'sai', 'x')).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it('uses a fresh IV every time', async () => {
    const { key } = await createVault('abcdefgh', FAST);
    expect(await seal(key, 'same')).not.toBe(await seal(key, 'same'));
  });

  it('asks for a long password with every kind of character', () => {
    expect(isStrongPassword('123456')).toBe(false);
    expect(isStrongPassword('matkhau123')).toBe(false);
    expect(passwordChecks('Matkhau123').filter((c) => !c.ok).map((c) => c.label)).toEqual([
      'Có ký tự đặc biệt (!@#-… hoặc dấu cách)',
    ]);
    // No accented letters: they may be typed differently on another keyboard.
    expect(isStrongPassword('Tôi ăn phở 3 lần')).toBe(false);
    expect(passwordChecks('Tôi ăn phở 3 lần').filter((c) => !c.ok).map((c) => c.label)).toEqual(['Không dùng chữ có dấu']);
    expect(isStrongPassword('Toi an pho 3 lan')).toBe(true);
    expect(isStrongPassword('abcDef-ghi2jk-lmnop3')).toBe(true); // iPhone's suggested style
  });

  it('opens the data with the recovery code and sets a new password', async () => {
    const { doc, key, recoveryCode } = await createVault('Old pass 1!', FAST);
    expect(recoveryCode).toMatch(/^([A-HJKMNP-Z2-9]{4}-){4}[A-HJKMNP-Z2-9]{4}$/);
    const sealed = await seal(key, 'giữ nguyên');
    // Typed in lower case without dashes still works.
    const typed = recoveryCode.toLowerCase().replace(/-/g, ' ');
    const recovered = await recoverVault(doc, typed, 'New pass 2!');
    expect(await unseal(recovered.key, sealed)).toBe('giữ nguyên');
    expect(await unseal(await openVault(recovered.doc, 'New pass 2!'), sealed)).toBe('giữ nguyên');
    await expect(openVault(recovered.doc, 'Old pass 1!')).rejects.toBeInstanceOf(WrongPasswordError);
    await expect(recoverVault(doc, newRecoveryCode(), 'x')).rejects.toBeInstanceOf(WrongRecoveryCodeError);
  });

  it('adds or replaces the recovery code of an existing vault, and keeps it on password change', async () => {
    const { doc } = await createVault('Pass word 1!', FAST);
    const withoutCode = { ...doc, recovery: undefined };
    const added = await addRecovery(withoutCode, 'Pass word 1!');
    await expect(recoverVault(withoutCode, added.recoveryCode, 'x')).rejects.toBeInstanceOf(WrongRecoveryCodeError);
    const changed = await rewrapVault(added.doc, 'Pass word 1!', 'Pass word 2!');
    expect((await recoverVault(changed, added.recoveryCode, 'Pass word 3!')).doc.id).toBe(doc.id);
    await expect(addRecovery(doc, 'wrong')).rejects.toBeInstanceOf(WrongPasswordError);
  });
});
