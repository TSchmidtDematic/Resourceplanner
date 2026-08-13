import { useState } from 'react'
import { Dialog } from '@headlessui/react'
import { useTranslation } from 'react-i18next'
import { authApi } from '../../api/endpoints'

interface Props {
  isOpen: boolean
  onClose: () => void
}

export default function ChangePasswordModal({ isOpen, onClose }: Props) {
  const { t } = useTranslation()
  const [currentPw, setCurrentPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  function reset() {
    setCurrentPw(''); setNewPw(''); setConfirmPw('')
    setError(''); setSuccess(false); setLoading(false)
  }

  function handleClose() { reset(); onClose() }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(''); setSuccess(false)
    if (newPw.length < 8 || !/[a-zA-Z]/.test(newPw) || !/[0-9]/.test(newPw)) {
      setError(t('auth.passwordTooShort')); return
    }
    if (newPw !== confirmPw) { setError(t('auth.passwordMismatch')); return }
    setLoading(true)
    try {
      await authApi.changePassword(currentPw, newPw)
      setSuccess(true)
      setCurrentPw(''); setNewPw(''); setConfirmPw('')
    } catch (err: any) {
      const detail = err?.response?.data?.detail
      setError(detail ?? t('auth.passwordChangeError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={isOpen} onClose={handleClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-sm">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white">
            <Dialog.Title className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('auth.changePassword')}
            </Dialog.Title>
            <button onClick={handleClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none">×</button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div>
              <label className="label">{t('auth.currentPassword')}</label>
              <input
                type="password" required value={currentPw}
                onChange={e => setCurrentPw(e.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                className="input" autoComplete="current-password"
              />
            </div>
            <div>
              <label className="label">{t('auth.newPassword')}</label>
              <input
                type="password" required minLength={8} value={newPw}
                onChange={e => setNewPw(e.target.value)}
                placeholder={t('auth.newPasswordPlaceholder')}
                className="input" autoComplete="new-password"
              />
            </div>
            <div>
              <label className="label">{t('auth.confirmPassword')}</label>
              <input
                type="password" required value={confirmPw}
                onChange={e => setConfirmPw(e.target.value)}
                placeholder={t('auth.confirmPasswordPlaceholder')}
                className="input" autoComplete="new-password"
              />
            </div>

            {error && (
              <p className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 hc:bg-black hc:border-2 hc:border-red-400 rounded-lg px-3 py-2">{error}</p>
            )}
            {success && (
              <p className="text-sm text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-800 hc:bg-black hc:border-2 hc:border-green-400 rounded-lg px-3 py-2">
                {t('auth.passwordChanged')}
              </p>
            )}

            <div className="flex gap-3 pt-1">
              <button type="button" className="btn-secondary flex-1" onClick={handleClose}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn-primary flex-1" disabled={loading}>
                {loading ? t('common.saving') : t('common.save')}
              </button>
            </div>
          </form>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}
