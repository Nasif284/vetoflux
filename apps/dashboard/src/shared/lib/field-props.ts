import type { ChangeEvent, FocusEvent } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";

type FieldElement = HTMLInputElement | HTMLSelectElement;

/** Turns what react-hook-form's `register` returns into props for `TextField`. */
export function textFieldProps(field: UseFormRegisterReturn) {
  return {
    name: field.name,
    inputRef: field.ref,
    onChange: (event: ChangeEvent<FieldElement>) => {
      void field.onChange(event);
    },
    onBlur: (event: FocusEvent<FieldElement>) => {
      void field.onBlur(event);
    },
  };
}

/** Turns what react-hook-form's `register` returns into props for `Select`. */
export function selectProps(field: UseFormRegisterReturn) {
  const { inputRef, ...props } = textFieldProps(field);
  return { ...props, selectRef: inputRef };
}
