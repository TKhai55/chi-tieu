import { describe, expect, it } from 'vitest';
import { createVault, isStrongPassword, openVault, passwordChecks, rewrapVault, seal, unseal, WrongPasswordError } from './vault';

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
});
