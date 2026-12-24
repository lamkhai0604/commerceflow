import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppDispatch, useAppSelector } from '@/app/hooks';
import { Alert } from '@/components/ui/Alert';
import { authActions, LOGOUT_NOTICE_DETAIL } from '@/features/auth/authSlice';
import { cn } from '@/lib/cn';

/** Success and info notices auto-dismiss after this delay (UI/UX specification, Toast). */
export const NOTICE_DURATION_MS = 4000;
/** A notice that offers a follow-up action (the log-out confirmation) stays longer, so the action can be reached (S8-D03). */
export const ACTION_NOTICE_DURATION_MS = 8000;

/**
 * Authentication notices. Session-expiry warnings stay until dismissed or resolved; success and info notices
 * dismiss themselves, and the timer pauses while the pointer or keyboard focus is on the notice. Inside the dialog
 * they render inline; elsewhere as a floating toast (`floating`).
 */
export default function AuthNotice({ floating = false }: { floating?: boolean }) {
  const dispatch = useAppDispatch();
  const { notice, noticeSeverity, noticeAction } = useAppSelector(state => state.auth);
  // Paused for one notice only: a new notice starts its own timer.
  const [pausedFor, setPausedFor] = useState<string>();
  const paused = !!notice && pausedFor === notice;
  const persistent = noticeSeverity === 'warning';
  const duration = noticeAction ? ACTION_NOTICE_DURATION_MS : NOTICE_DURATION_MS;

  useEffect(() => {
    if (!notice || persistent || paused) return;
    const timer = window.setTimeout(() => dispatch(authActions.dismissNotice()), duration);
    return () => window.clearTimeout(timer);
  }, [notice, persistent, paused, duration, dispatch]);

  if (!notice) return null;
  const alert = (
    <div onMouseEnter={() => setPausedFor(notice)} onMouseLeave={() => setPausedFor(undefined)}
      onFocus={() => setPausedFor(notice)} onBlur={() => setPausedFor(undefined)}
      className={cn(floating && 'pointer-events-auto w-full sm:w-auto sm:max-w-sm')}>
      <Alert tone={persistent ? 'warning' : noticeSeverity === 'info' ? 'info' : 'success'} role={persistent ? 'alert' : 'status'}
        onDismiss={() => dispatch(authActions.dismissNotice())}
        className={cn(floating && 'bg-white shadow-(--shadow-overlay)')}>
        {noticeAction === 'login' ? (
          <>
            <p className="font-semibold">{notice}</p>
            <p className="mt-0.5 text-stone-900">{LOGOUT_NOTICE_DETAIL}</p>
            <button type="button" onClick={() => dispatch(authActions.openDialog('login'))}
              className="-mx-1 mt-1 inline-flex min-h-11 items-center rounded-lg px-1 font-semibold text-pine-700 underline underline-offset-4 hover:text-pine-800">
              Log in again
            </button>
          </>
        ) : notice}
      </Alert>
    </div>
  );
  // The floating notice is rendered on the body: the sticky header creates a containing block (backdrop blur)
  // that would otherwise pin it over the header controls.
  return floating
    ? createPortal(<div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center sm:inset-x-auto sm:right-6 sm:bottom-6">{alert}</div>, document.body)
    : alert;
}
