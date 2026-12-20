import { beforeEach, expect, it, vi } from 'vitest';
import { deferred } from './helpers/deferred.js';
vi.mock('../src/router.js', () => ({ showScreen: vi.fn() }));
vi.mock('../src/utils.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/ui/tutorial.js', () => ({ openTutorial: vi.fn() }));
let ui, API, store, fields, showScreen;
beforeEach(async () => {
  vi.resetModules(); fields = new Map();
  vi.stubGlobal('document', { getElementById: id => {
    if (!fields.has(id)) fields.set(id, { value: '', disabled: false, hidden: false, focus: vi.fn(), select: vi.fn(), textContent: 'Button' });
    return fields.get(id);
  } });
  store = await import('../src/state.js');
  ({ API } = await import('../src/api.js'));
  ({ showScreen } = await import('../src/router.js'));
  ui = await import('../src/ui/onboarding.js');
  ui.resetOnboarding();
  fields.get('input-nome').value = 'Ada'; fields.get('input-email').value = 'ada@example.test';
  vi.spyOn(API, 'requestOtp').mockResolvedValue({});
  vi.spyOn(API, 'verifyOtp').mockResolvedValue({ user: { id: 'A', nome: 'Ada' } });
  vi.spyOn(API, 'getTastings').mockResolvedValue([]);
});

it('una vecchia richiesta OTP non riapre il modulo dopo reset', async () => {
  const pending = deferred(); API.requestOtp.mockReturnValue(pending.promise);
  const request = ui.requestOtp(); ui.resetOnboarding(); pending.resolve({}); await request;
  expect(fields.get('onboarding-otp-group').hidden).toBe(true);
  expect(fields.get('input-email').value).toBe('');
});

it('una verifica tardiva non ripristina l’utente dopo invalidazione', async () => {
  await ui.requestOtp(); fields.get('input-otp').value = '123456';
  const pending = deferred(); API.verifyOtp.mockReturnValue(pending.promise);
  const verify = ui.verifyOtp(vi.fn(), vi.fn());
  store.clearUserState(); ui.resetOnboarding();
  pending.resolve({ user: { id: 'A' } }); await verify;
  expect(store.state.utente.id).toBe('');
  expect(API.getTastings).not.toHaveBeenCalled();
  expect(showScreen).not.toHaveBeenCalled();
});

it('un cambio di sessione durante il caricamento non naviga alla home', async () => {
  await ui.requestOtp(); fields.get('input-otp').value = '123456';
  const pending = deferred(); API.getTastings.mockReturnValue(pending.promise);
  const renderHome = vi.fn(); const verify = ui.verifyOtp(vi.fn(), renderHome);
  await vi.waitFor(() => expect(API.getTastings).toHaveBeenCalledOnce());
  store.clearUserState(); ui.resetOnboarding(); pending.resolve([]); await verify;
  expect(renderHome).not.toHaveBeenCalled(); expect(showScreen).not.toHaveBeenCalled();
  expect(fields.get('onboarding-verify-btn').disabled).toBe(false);
});

it('una sola verifica può emettere cookie e il reset manuale attende il completamento', async () => {
  await ui.requestOtp(); fields.get('input-otp').value = '123456';
  const pending = deferred(); API.verifyOtp.mockReturnValue(pending.promise);
  const first = ui.verifyOtp(vi.fn(), vi.fn());
  ui.restartOtpFlow(); await ui.verifyOtp(vi.fn(), vi.fn());
  expect(API.verifyOtp).toHaveBeenCalledOnce(); expect(fields.get('onboarding-otp-group').hidden).toBe(false);
  pending.resolve({ user: { id: 'A' } }); await first;
  expect(showScreen).toHaveBeenCalledWith('home');
});

it('dopo il codice apre la cantina del tag avvicinato prima dell’accesso', async () => {
  await ui.requestOtp(); fields.get('input-otp').value = '123456';
  store.setPendingCantinaId('lunastorta');
  const openCantina = vi.fn(() => true); const renderHome = vi.fn();
  await ui.verifyOtp(vi.fn(), renderHome, openCantina);
  expect(openCantina).toHaveBeenCalledWith('lunastorta');
  expect(store.pendingCantinaId).toBe(null);
  expect(renderHome).not.toHaveBeenCalled();
});

it('se la cantina in attesa non ha vini nel catalogo apre il passaporto', async () => {
  await ui.requestOtp(); fields.get('input-otp').value = '123456';
  store.setPendingCantinaId('sconosciuta');
  const renderHome = vi.fn();
  await ui.verifyOtp(vi.fn(), renderHome, () => false);
  expect(showScreen).toHaveBeenCalledWith('home');
  expect(renderHome).toHaveBeenCalled();
});

it('dopo un ricaricamento riapre il passaggio del codice senza nuova email, poi lo dimentica', async () => {
  const storage = new Map();
  vi.stubGlobal('sessionStorage', { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) });
  await ui.requestOtp();
  vi.resetModules();
  ui = await import('../src/ui/onboarding.js');
  ({ API } = await import('../src/api.js'));
  vi.spyOn(API, 'requestOtp'); vi.spyOn(API, 'verifyOtp').mockResolvedValue({ user: { id: 'A', nome: 'Ada' } }); vi.spyOn(API, 'getTastings').mockResolvedValue([]);
  fields.get('input-nome').value = ''; fields.get('onboarding-otp-group').hidden = true;
  expect(ui.restoreOtpRequest()).toBe(true);
  expect(fields.get('onboarding-otp-group').hidden).toBe(false);
  expect(fields.get('input-nome').value).toBe('Ada');
  expect(API.requestOtp).not.toHaveBeenCalled();
  fields.get('input-otp').value = '123456';
  await ui.verifyOtp(vi.fn(), vi.fn());
  expect(API.verifyOtp).toHaveBeenCalledWith('Ada', 'ada@example.test', '123456');
  expect(storage.size).toBe(0);
  vi.unstubAllGlobals();
});

it('ignora una richiesta salvata scaduta', () => {
  const saved = JSON.stringify({ nome: 'Ada', email: 'ada@example.test', savedAt: Date.now() - 3 * 60 * 60 * 1000 });
  const storage = new Map([['vino:otp-request', saved]]);
  vi.stubGlobal('sessionStorage', { getItem: key => storage.get(key) ?? null, setItem: vi.fn(), removeItem: key => storage.delete(key) });
  expect(ui.restoreOtpRequest()).toBe(false);
  expect(storage.size).toBe(0);
  vi.unstubAllGlobals();
});

it('il reinvio del codice attende 60 secondi e poi richiede un nuovo codice alla stessa email', async () => {
  vi.useFakeTimers();
  await ui.requestOtp();
  const resend = fields.get('onboarding-resend-btn');
  expect(resend.hidden).toBe(false);
  expect(resend.disabled).toBe(true);
  expect(resend.textContent).toBe('Reinvia il codice tra 60 s');
  await ui.resendOtp();
  expect(API.requestOtp).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60000);
  expect(resend.disabled).toBe(false);
  expect(resend.textContent).toBe('Reinvia il codice');
  fields.get('input-otp').value = '111111';
  await ui.resendOtp();
  expect(API.requestOtp).toHaveBeenCalledTimes(2);
  expect(API.requestOtp).toHaveBeenLastCalledWith('ada@example.test');
  expect(fields.get('input-otp').value).toBe('');
  expect(resend.disabled).toBe(true);
  ui.resetOnboarding();
  expect(vi.getTimerCount()).toBe(0);
});

it('un reinvio rifiutato riabilita il pulsante e mostra il motivo', async () => {
  vi.useFakeTimers();
  await ui.requestOtp();
  vi.advanceTimersByTime(60000);
  const { showToast } = await import('../src/utils.js');
  API.requestOtp.mockRejectedValueOnce(new Error('Troppi tentativi. Attendi 600 secondi.'));
  await ui.resendOtp();
  expect(showToast).toHaveBeenLastCalledWith('Troppi tentativi. Attendi 600 secondi.', 'error');
  expect(fields.get('onboarding-resend-btn').disabled).toBe(false);
  ui.resetOnboarding();
});

it('un reinvio oltre il limite blocca il pulsante per il tempo indicato dal server', async () => {
  vi.useFakeTimers();
  await ui.requestOtp();
  vi.advanceTimersByTime(60000);
  const { ApiError } = await import('../src/api.js');
  API.requestOtp.mockRejectedValueOnce(new ApiError('Troppi tentativi. Attendi 600 secondi.', 429, {}, 600));
  await ui.resendOtp();
  const resend = fields.get('onboarding-resend-btn');
  expect(resend.disabled).toBe(true);
  expect(resend.textContent).toBe('Reinvia il codice tra 600 s');
  vi.advanceTimersByTime(600000);
  expect(resend.disabled).toBe(false);
  ui.resetOnboarding();
});
