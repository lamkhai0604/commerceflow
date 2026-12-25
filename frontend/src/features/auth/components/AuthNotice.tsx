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
  const { notice } = useAppSelector(state => state.auth);
  if (!notice) return null;
  // Keyed by the notice so every notice starts with its own timer and pause state.
  return <Notice key={notice} floating={floating} />;
}

function Notice({ floating }: { floating: boolean }) {
  const dispatch = useAppDispatch();
  const { notice, noticeSeverity, noticeAction } = useAppSelector(state => state.auth);
  // Pointer and keyboard focus pause the timer independently: leaving with the pointer while a button inside still
  // has focus keeps it paused, and so does moving focus from one button of the notice to another (review R02).
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const persistent = noticeSeverity === 'warning';
  const duration = noticeAction ? ACTION_NOTICE_DURATION_MS : NOTICE_DURATION_MS;
  const paused = hovered || focused;

  useEffect(() => {
    if (persistent || paused) return;
    const timer = window.setTimeout(() => dispatch(authActions.dismissNotice()), duration);
    return () => window.clearTimeout(timer);
  }, [persistent, paused, duration, dispatch]);

  const alert = (
    <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}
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
