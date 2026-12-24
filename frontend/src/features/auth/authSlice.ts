import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { AuthField, AuthFailure, LoginPayload, RegisterPayload, UserProfile } from './authModels';
export type { LoginPayload } from './authModels';

export interface AuthState {
  isLoggedIn: boolean;
  initializing: boolean;
  pending?: 'login' | 'register' | 'logout' | 'refresh';
  currentUser?: UserProfile;
  error?: AuthFailure;
  errorVersion: number;
  notice?: string;
  noticeSeverity?: 'success' | 'warning' | 'info';
  /** Follow-up offered with the notice: "Log in again" after a log-out. */
  noticeAction?: 'login';
  /** Increases on every confirmed log-out, so views can react to it (for example, leave a members-only page). */
  logoutCount: number;
  loginEmail?: string;
  dialog?: 'login' | 'register';
  csrfReady: boolean;
}
export const initialState: AuthState = { isLoggedIn: false, initializing: true, csrfReady: false, errorVersion: 0, logoutCount: 0 };
export const LOGOUT_NOTICE = "You're logged out.";
export const LOGOUT_NOTICE_DETAIL = 'Your cart and orders are saved in your account for next time.';
const authSlice = createSlice({ name: 'auth', initialState, reducers: {
  login(state, _action: PayloadAction<LoginPayload>) { state.pending = 'login'; state.error = undefined; state.notice = undefined; state.noticeAction = undefined; },
  register(state, _action: PayloadAction<RegisterPayload>) { state.pending = 'register'; state.error = undefined; },
  logout(state) { state.pending = 'logout'; state.error = undefined; state.notice = undefined; state.noticeAction = undefined; },
  refreshCsrf(state) { state.pending = 'refresh'; state.error = undefined; },
  securitySettled(state) { state.pending = undefined; },
  csrfReady(state, action: PayloadAction<boolean>) { state.csrfReady = action.payload; },
  restored(state, action: PayloadAction<UserProfile | undefined>) {
    state.initializing = false; state.currentUser = action.payload; state.isLoggedIn = !!action.payload;
  },
  loginSuccess(state, action: PayloadAction<UserProfile>) {
    state.currentUser = action.payload; state.isLoggedIn = true;
    state.pending = 'refresh'; state.dialog = undefined; state.notice = 'You have successfully logged in.'; state.noticeSeverity = 'success'; state.noticeAction = undefined;
  },
  registered(state, action: PayloadAction<string>) {
    state.pending = undefined; state.dialog = 'login'; state.loginEmail = action.payload;
    state.notice = 'Account created successfully. Please log in.'; state.noticeSeverity = 'success'; state.noticeAction = undefined;
  },
  /**
   * The server confirmed the log-out. Identity, authorization and account data end here, at once: members-only pages
   * close (`logoutCount`) and the cart and API client drop the account (cart saga). `pending` stays 'logout' only as
   * presentation, so the header keeps "Logging out..." until `loggedOut` (S8-D03, review finding R01).
   */
  sessionEnded(state) {
    state.currentUser = undefined; state.isLoggedIn = false; state.csrfReady = false; state.logoutCount += 1;
  },
  /** Feedback only, after the minimum feedback time: the session already ended with `sessionEnded`. */
  loggedOut(state) {
    state.pending = 'refresh'; state.notice = LOGOUT_NOTICE; state.noticeSeverity = 'success'; state.noticeAction = 'login';
  },
  failed(state, action: PayloadAction<AuthFailure>) { state.pending = undefined; state.error = action.payload; state.errorVersion += 1; },
  refreshed(state) { state.pending = undefined; state.notice = 'Security verification refreshed. Please submit again.'; state.noticeSeverity = 'info'; state.noticeAction = undefined; },
  sessionExpired(state) {
    const wasAuthenticated = state.isLoggedIn;
    state.currentUser = undefined; state.isLoggedIn = false; state.csrfReady = false;
    if (wasAuthenticated) { state.dialog = 'login'; state.notice = 'Your session has expired. Please log in again.'; state.noticeSeverity = 'warning'; state.noticeAction = undefined; }
  },
  openDialog(state, action: PayloadAction<'login' | 'register'>) {
    state.dialog = action.payload; state.error = undefined; state.notice = undefined; state.noticeAction = undefined;
  },
  prefillLogin(state, action: PayloadAction<string>) {
    state.dialog = 'login'; state.loginEmail = action.payload; state.error = undefined; state.notice = undefined; state.noticeAction = undefined;
  },
  closeDialog(state) { if (!state.pending) { state.dialog = undefined; state.error = undefined; state.notice = undefined; state.noticeAction = undefined; } },
  clearFieldError(state, action: PayloadAction<AuthField>) {
    if (state.error?.fields) delete state.error.fields[action.payload];
  },
  dismissNotice(state) { state.notice = undefined; state.noticeAction = undefined; },
  dismissFeedback(state) { state.error = undefined; state.notice = undefined; state.noticeAction = undefined; },
} });
export const authActions = authSlice.actions;
export default authSlice.reducer;
