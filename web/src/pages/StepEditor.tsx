import { createId } from '@core/domain/ids';
import { mergeStepWithNext, renumberSteps, replaceStep, splitStep } from '@core/domain/protocol';
import type { ProtocolStep } from '@core/domain/types';

export function StepEditor({
  steps,
  disabled,
  onChange,
}: {
  steps: ProtocolStep[];
  disabled?: boolean;
  onChange: (steps: ProtocolStep[]) => void;
}) {
  return (
    <div className="stack" id="protocol-steps">
      <button type="button" className="ghost" disabled={disabled} onClick={() => onChange(renumberSteps(steps))}>Renumber 1 to {steps.length}</button>
      {steps.map((step, index) => (
        <article key={step.id} className="card">
          <label className="field">
            <span>Step</span>
            <input
              type="text"
              value={step.number}
              disabled={disabled}
              onChange={(event) => onChange(replaceStep(steps, step.id, { number: event.target.value }))}
            />
          </label>
          <textarea
            value={step.text}
            disabled={disabled}
            onChange={(event) => onChange(replaceStep(steps, step.id, { text: event.target.value }))}
          />
          <div className="row">
            <button type="button" className="ghost" disabled={disabled || index === steps.length - 1} onClick={() => onChange(mergeStepWithNext(steps, step.id))}>Merge with next</button>
            <button type="button" className="ghost" disabled={disabled} onClick={() => onChange(splitStep(steps, step.id, createId()))}>Split</button>
          </div>
        </article>
      ))}
    </div>
  );
}
