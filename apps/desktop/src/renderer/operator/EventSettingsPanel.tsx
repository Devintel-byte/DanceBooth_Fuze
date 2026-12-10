import { useEffect, useMemo, useRef, useState } from 'react';
import { colorWarnings, themeFor, type BootstrapData, type EventCustomization } from '@booth/contracts';
import { booth } from '../shared/booth';

type Defaults = NonNullable<BootstrapData['customization']>['defaults'];

/** Form state: everything as the operator sees it (saved value, or the event's own). */
interface Form {
  productName: string;
  productNameAccent: string;
  eventName: string;
  tagline: string;
  meterLabel: string;
  primaryColor: string;
  accentColor: string;
  stageColor: string;
  /** Asset path of the logo, or null for none. */
  logo: string | null;
  maxDanceSec: number;
  resultsDisplaySec: number;
}

function formFrom(values: EventCustomization, d: Defaults): Form {
  return {
    productName: values.productName ?? d.productName,
    productNameAccent: values.productNameAccent ?? d.productNameAccent,
    eventName: values.eventName ?? d.eventName,
    tagline: values.tagline ?? d.tagline,
    meterLabel: values.meterLabel ?? d.meterLabel,
    primaryColor: values.primaryColor ?? d.primaryColor,
    accentColor: values.accentColor ?? d.accentColor,
    stageColor: values.stageColor ?? d.stageColor,
    logo: values.logo !== undefined ? values.logo : d.logo,
    maxDanceSec: values.maxDanceSec ?? 0,
    resultsDisplaySec: values.resultsDisplaySec ?? d.resultsDisplaySec,
  };
}

/** Only what differs from the event's own values is saved, so "Reset to defaults" is simply nothing. */
export function toCustomization(f: Form, d: Defaults): EventCustomization {
  const out: EventCustomization = {};
  const text = (k: 'productName' | 'productNameAccent' | 'eventName' | 'tagline' | 'meterLabel') => {
    const v = f[k].trim();
    if (v !== d[k] && (v || k === 'productNameAccent' || k === 'tagline')) out[k] = v;
  };
  text('productName');
  text('productNameAccent');
  text('eventName');
  text('tagline');
  text('meterLabel');
  for (const k of ['primaryColor', 'accentColor', 'stageColor'] as const) if (f[k].toLowerCase() !== d[k].toLowerCase()) out[k] = f[k].toLowerCase();
  if (f.logo !== d.logo) out.logo = f.logo;
  if (f.maxDanceSec > 0) out.maxDanceSec = f.maxDanceSec;
  if (f.resultsDisplaySec !== d.resultsDisplaySec) out.resultsDisplaySec = f.resultsDisplaySec;
  return out;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const DANCE_STEPS = [15, 20, 25, 30, 35, 40, 45, 50, 55, 60];

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <label className="color-field">
      {label}
      <span className="color-inputs">
        <input type="color" aria-label={`${label} picker`} value={HEX.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} />
        <input
          type="text"
          aria-label={`${label} hex`}
          value={text}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            if (HEX.test(e.target.value)) onChange(e.target.value);
          }}
        />
      </span>
    </label>
  );
}

/**
 * Event settings: the name, colours, logo and timings players see, made from
 * the console instead of editing the event profile file. Saved per event and
 * applied when the participant screen reloads (the console asks first when a
 * session is running).
 */
export function EventSettingsPanel({
  boot,
  sessionActive,
  onSaved,
  confirm,
  notify,
}: {
  boot: BootstrapData;
  sessionActive: boolean;
  onSaved: (next: BootstrapData) => void;
  confirm: (title: string, message: string, label: string, run: () => void) => void;
  notify: (message: string) => void;
}) {
  const info = boot.customization;
  const defaults = info?.defaults;
  const saved = useMemo(() => (defaults ? formFrom(info.values, defaults) : null), [info, defaults]);
  const [form, setForm] = useState<Form | null>(saved);
  const [busy, setBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setForm(saved), [saved]);

  const theme = useMemo(() => (form ? themeFor(boot.profile.colors, form) : null), [form, boot.profile.colors]);
  const warnings = useMemo(() => (theme ? colorWarnings(theme) : []), [theme]);
  if (!info || !defaults || !form || !saved) return null;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const values = toCustomization(form, defaults);
  const dirty = JSON.stringify(values) !== JSON.stringify(toCustomization(saved, defaults));
  const isDefault = Object.keys(values).length === 0;
  const nameOk = form.productName.trim().length > 0 && form.eventName.trim().length > 0 && form.meterLabel.trim().length > 0;
  const accentMissing = !!form.productNameAccent.trim() && !form.productName.includes(form.productNameAccent.trim());
  const songSec = info.longestDanceSec;
  const steps = DANCE_STEPS.filter((s) => s < songSec);

  const apply = async (next: EventCustomization, what: string) => {
    setBusy(true);
    try {
      const nb = await booth().setCustomization(next);
      onSaved(nb);
      const reload = () => {
        void booth().reloadParticipant();
        notify(`${what} The participant screen and leaderboard have been updated.`);
      };
      if (sessionActive) {
        confirm(
          'Apply to the participant screen now?',
          'The settings are saved. Applying them now reloads the participant screen and ends the current session. Choose Cancel to keep the session going and apply them afterwards with Maintenance → Reload participant screen.',
          'Apply now',
          reload,
        );
      } else reload();
    } catch (e) {
      notify(`Event settings were not saved: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File | undefined) => {
    setLogoError(null);
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return setLogoError('That image is larger than 3 MB. Use a smaller file.');
    const res = await booth().uploadLogo(new Uint8Array(await file.arrayBuffer()));
    if (res.ok) set('logo', res.logo);
    else setLogoError(res.error);
  };

  return (
    <section className="panel wide event-settings" aria-labelledby="event-settings-title">
      <h2 id="event-settings-title">Event settings</h2>
      <p className="small">What players see on the participant screen and the leaderboard. Saved on this PC for the {defaults.eventName} event.</p>

      <div className="es-grid">
        <fieldset>
          <legend>Name</legend>
          <label>
            App name
            <input type="text" value={form.productName} maxLength={40} onChange={(e) => set('productName', e.target.value)} />
          </label>
          <label>
            Highlighted word (in the primary colour)
            <input type="text" value={form.productNameAccent} maxLength={40} placeholder="none" onChange={(e) => set('productNameAccent', e.target.value)} />
          </label>
          {accentMissing && <span className="field-warn">The highlighted word must be part of the app name.</span>}
          <label>
            Event name
            <input type="text" value={form.eventName} maxLength={60} onChange={(e) => set('eventName', e.target.value)} />
          </label>
          <label>
            Start screen line
            <input type="text" value={form.tagline} maxLength={80} onChange={(e) => set('tagline', e.target.value)} />
          </label>
          <label>
            Meter label
            <input type="text" value={form.meterLabel} maxLength={30} onChange={(e) => set('meterLabel', e.target.value)} />
          </label>
        </fieldset>

        <fieldset>
          <legend>Colours</legend>
          <ColorField label="Primary (buttons, name)" value={form.primaryColor} onChange={(v) => set('primaryColor', v)} />
          <ColorField label="Accent (energy meter, lights)" value={form.accentColor} onChange={(v) => set('accentColor', v)} />
          <ColorField label="Stage background" value={form.stageColor} onChange={(v) => set('stageColor', v)} />
          {theme && (
            <div className="es-preview" style={{ background: theme.stageBackground }} aria-label="Colour preview">
              <span className="es-preview-name">
                <b style={{ color: theme.brandOrange }}>{form.productNameAccent.trim() && !accentMissing ? form.productNameAccent.trim() : ''}</b>
                {form.productNameAccent.trim() && !accentMissing ? form.productName.replace(form.productNameAccent.trim(), '') : form.productName}
              </span>
              <span className="es-preview-button" style={{ background: theme.brandOrangeDark }}>
                Start dancing
              </span>
              <span className="es-preview-meter" style={{ color: theme.brandGold, borderColor: theme.brandGold }}>
                {form.meterLabel}
              </span>
            </div>
          )}
          {warnings.length > 0 && (
            <ul className="field-warn" aria-live="polite">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </fieldset>

        <fieldset>
          <legend>Logo</legend>
          <div className="es-logo">
            {form.logo ? <img src={`${boot.app.assetBaseUrl}${form.logo}`} alt="Current logo" /> : <span className="small">No logo</span>}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void upload(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
          <div className="buttons">
            <button type="button" onClick={() => fileRef.current?.click()}>
              Upload logo…
            </button>
            <button type="button" disabled={!form.logo} onClick={() => set('logo', null)}>
              Remove logo
            </button>
          </div>
          {logoError && <span className="field-warn">{logoError}</span>}
          <p className="small">PNG, JPEG or WebP, up to 3 MB. Shown unaltered top right and on the leaderboard.</p>
        </fieldset>

        <fieldset>
          <legend>Session</legend>
          <label>
            Dance length
            <select value={form.maxDanceSec} onChange={(e) => set('maxDanceSec', Number(e.target.value))}>
              <option value={0}>Whole song (about {songSec} s)</option>
              {steps.map((s) => (
                <option key={s} value={s}>
                  {s} seconds
                </option>
              ))}
            </select>
          </label>
          <label>
            Results screen (seconds)
            <input type="number" min={5} max={120} value={form.resultsDisplaySec} onChange={(e) => set('resultsDisplaySec', Math.max(5, Math.min(120, Math.round(Number(e.target.value) || 5))))} />
          </label>
          <p className="small">A shorter dance fades the music out early; the energy meter scales so the stage can still be fully powered.</p>
        </fieldset>
      </div>

      <div className="buttons">
        <button className="primary" disabled={!dirty || !nameOk || accentMissing || busy} onClick={() => void apply(values, 'Event settings saved.')}>
          Save and apply
        </button>
        <button disabled={!dirty || busy} onClick={() => setForm(saved)}>
          Discard changes
        </button>
        <button
          disabled={(isDefault && Object.keys(info.values).length === 0) || busy}
          onClick={() =>
            confirm('Reset event settings?', `Name, colours, logo and timings go back to the ${defaults.eventName} defaults.`, 'Reset to defaults', () => void apply({}, 'Event settings reset to defaults.'))
          }
        >
          Reset to defaults
        </button>
      </div>
    </section>
  );
}
