// Type | Voice: the switch from the coach's note editor (input-switch.js), with only the ways that work for players.
import { PLAYER_MODES, modeState } from '../input-switch.js';

export interface SwitchState { recording: boolean; timer: string }

export function InputSwitch({ current, onChoose, ...state }: SwitchState & { current: string; onChoose: (mode: string) => void }) {
  return (
    <div className="input-switch pa-input-switch" role="tablist" aria-label="How do you want to write? Alt+1 or Alt+2" data-pa-switch="">
      {PLAYER_MODES.map(m => {
        const { recording, label, className } = modeState(m, state);
        return (
          <button key={m.id} type="button" role="tab" className={className} data-input={m.id} aria-selected={current === m.id}
            aria-label={`${label} (Alt+${m.key})`} title={`${label} · Alt+${m.key}`} aria-pressed={recording || undefined} onClick={() => onChoose(m.id)}>
            <span className="im-icon" aria-hidden="true">{recording ? '●' : m.icon}</span><span className="im-label">{recording ? state.timer : m.label}</span>
          </button>
        );
      })}
    </div>
  );
}
