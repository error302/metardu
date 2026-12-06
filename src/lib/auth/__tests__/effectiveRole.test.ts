import { resolveEffectiveRole } from '../effectiveRole'

describe('resolveEffectiveRole', () => {
  it('grants super_admin to a verified ADMIN_EMAILS address', () => {
    expect(resolveEffectiveRole({
      databaseRole: 'surveyor',
      email: 'Owner@Example.com',
      emailVerified: true,
      adminEmails: 'owner@example.com, second@example.com',
    })).toBe('super_admin')
  })

  it('does not grant email authority to an unverified address', () => {
    expect(resolveEffectiveRole({
      databaseRole: 'surveyor',
      email: 'owner@example.com',
      emailVerified: false,
      adminEmails: 'owner@example.com',
    })).toBe('surveyor')
  })

  it('keeps the stored role when the email list is empty or blank', () => {
    expect(resolveEffectiveRole({
      databaseRole: 'admin',
      email: 'someone@example.com',
      emailVerified: true,
      adminEmails: ' , ',
    })).toBe('admin')
  })

  it('grants super_admin to a verified platform owner address', () => {
    expect(resolveEffectiveRole({
      databaseRole: 'user',
      email: 'owner@example.com',
      emailVerified: true,
      platformOwnerEmail: 'owner@example.com',
    })).toBe('super_admin')
  })

  it('falls back to the profile role only when no account role is assigned', () => {
    expect(resolveEffectiveRole({
      databaseRole: 'user',
      profileRole: 'surveyor',
    })).toBe('surveyor')
    expect(resolveEffectiveRole({
      databaseRole: 'admin',
      profileRole: 'surveyor',
    })).toBe('admin')
  })

  it('defaults to surveyor when nothing is assigned', () => {
    expect(resolveEffectiveRole({ databaseRole: null })).toBe('surveyor')
    expect(resolveEffectiveRole({ databaseRole: '', fallbackRole: 'user' })).toBe('user')
  })
})
