import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import style from "../styles/components/FormField.module.css";

export interface FormFieldProps {
  id: string;
  name: string;
  label: string;
  type?: "text" | "email" | "password";
  textarea?: boolean;
  value: string;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  autocomplete?: string;
  onInput: (value: string) => void;
}

/**
 * Label above the control, optional error below it.
 * The DOM id is the caller's; styling goes through the module class.
 */
export default function FormField(props: FormFieldProps): JSX.Element {
  return (
    <div
      id={style.formField}
      class={props.disabled === true ? style.disabled : undefined}
    >
      <label class={style.fieldLabel} for={props.id}>
        {props.label}
      </label>
      <Show
        when={props.textarea === true}
        fallback={
          <input
            class={style.fieldInput}
            id={props.id}
            name={props.name}
            type={props.type ?? "text"}
            value={props.value}
            placeholder={props.placeholder}
            disabled={props.disabled}
            autocomplete={props.autocomplete}
            aria-invalid={props.error ? "true" : undefined}
            aria-describedby={props.error ? `${props.id}-error` : undefined}
            onInput={(event) => props.onInput(event.currentTarget.value)}
          />
        }
      >
        <textarea
          class={style.fieldInput}
          id={props.id}
          name={props.name}
          value={props.value}
          placeholder={props.placeholder}
          disabled={props.disabled}
          autocomplete={props.autocomplete}
          aria-invalid={props.error ? "true" : undefined}
          aria-describedby={props.error ? `${props.id}-error` : undefined}
          onInput={(event) => props.onInput(event.currentTarget.value)}
        />
      </Show>
      <Show when={props.error}>
        {(error) => (
          <p class={style.fieldError} id={`${props.id}-error`}>
            {error()}
          </p>
        )}
      </Show>
    </div>
  );
}
