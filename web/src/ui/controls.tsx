import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox'
import { Select as BaseSelect } from '@base-ui/react/select'
import { Switch as BaseSwitch } from '@base-ui/react/switch'
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip'
import { Check, ChevronDown, Copy, Eye, EyeOff, Search as SearchIcon, Upload, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'
import { cx } from './cx.ts'

type Look = 'solid' | 'line' | 'quiet' | 'danger'

const LOOKS: Record<Look, string> = {
  solid: 'bg-white text-black hover:bg-bright disabled:bg-raise disabled:text-faint',
  line: 'border border-edge text-ink hover:border-faint hover:bg-raise disabled:border-line disabled:text-faint disabled:hover:bg-transparent',
  quiet: 'text-soft hover:bg-raise hover:text-ink disabled:text-faint disabled:hover:bg-transparent',
  danger: 'border border-edge text-fail hover:border-fail disabled:border-line disabled:text-faint',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: Look
  busy?: boolean
  icon?: ReactNode
}

const lacks = (className: string | undefined, prefix: string) => !className?.split(/\s+/).some((name) => name.startsWith(prefix))

export function Button({ look = 'line', busy = false, icon, children, className, disabled, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors duration-100 select-none',
        LOOKS[look],
        lacks(className, 'h-') && lacks(className, 'size-') && 'h-8',
        children ? lacks(className, 'px-') && 'px-3' : lacks(className, 'size-') && 'w-8',
        className,
      )}
      {...props}
    >
      {busy ? <Spinner /> : icon}
      {children}
    </button>
  )
}

export function Spinner() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      className="animate-spin"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M8 1.75A6.25 6.25 0 1 1 1.75 8" />
    </svg>
  )
}

export interface Option<T extends string> {
  value: T
  label: string
  hint?: string
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
  quiet = false,
}: {
  value: T
  options: Option<T>[]
  onChange: (value: T) => void
  label: string
  className?: string
  quiet?: boolean
}) {
  return (
    <BaseSelect.Root items={options} value={value} onValueChange={(next) => next !== null && onChange(next as T)}>
      <BaseSelect.Trigger
        aria-label={label}
        className={cx(
          'inline-flex h-8 items-center justify-between gap-2 rounded-md px-3 text-sm whitespace-nowrap select-none data-popup-open:bg-raise',
          quiet ? 'text-soft hover:text-ink' : 'border border-edge hover:border-faint hover:bg-raise',
          className,
        )}
      >
        <BaseSelect.Value className="truncate" />
        <BaseSelect.Icon className="text-faint">
          <ChevronDown size={14} />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner align="start" sideOffset={6} alignItemWithTrigger={false} className="z-50 outline-hidden">
          <BaseSelect.Popup className="max-h-(--available-height) min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto rounded-lg border border-edge bg-sheet p-1 text-sm shadow-2xl shadow-black transition-[opacity,scale] duration-100 data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0">
            <BaseSelect.List>
              {options.map((option) => (
                <BaseSelect.Item
                  key={option.value}
                  value={option.value}
                  className="grid cursor-default grid-cols-[1fr_16px] items-center gap-4 rounded-md py-1.5 pr-2 pl-3 outline-hidden select-none data-highlighted:bg-raise"
                >
                  <span className="min-w-0">
                    <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
                    {option.hint && <span className="block text-xs text-faint">{option.hint}</span>}
                  </span>
                  <BaseSelect.ItemIndicator>
                    <Check size={14} strokeWidth={2.5} />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  )
}

export function Segments<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: Option<T>[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-8 w-fit items-center rounded-md border border-edge p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cx(
            'h-full rounded-sm px-2.5 text-sm whitespace-nowrap',
            option.value === value ? 'bg-raise text-ink' : 'text-soft hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Choice<T extends string>({
  label,
  value,
  options,
  hint,
  onChange,
}: {
  label: string
  value: T
  options: Option<T>[]
  hint: string
  onChange: (value: T) => void
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <Segments label={label} value={value} options={options} onChange={onChange} />
      <p className="max-w-prose text-xs text-faint">{hint}</p>
    </div>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  className?: string
}) {
  const [draft, setDraft] = useState(value)
  const last = useRef(value)
  useEffect(() => {
    if (value !== last.current) {
      last.current = value
      setDraft(value)
    }
  }, [value])
  useEffect(() => {
    if (draft === last.current) return
    const timer = setTimeout(() => {
      last.current = draft
      onChange(draft)
    }, 250)
    return () => clearTimeout(timer)
  }, [draft, onChange])
  return (
    <div className={cx('relative flex h-8 items-center', className)}>
      <SearchIcon size={14} className="pointer-events-none absolute left-2.5 text-faint" />
      <input
        type="search"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        className="h-full w-full rounded-md border border-edge bg-transparent pr-8 pl-8 text-sm placeholder:text-faint hover:border-faint focus-visible:outline-offset-0 [&::-webkit-search-cancel-button]:hidden"
      />
      {draft && (
        <button
          type="button"
          aria-label="Suche leeren"
          onClick={() => setDraft('')}
          className="absolute right-1.5 rounded-sm p-1 text-faint hover:text-ink"
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <BaseSwitch.Root
      checked={checked}
      onCheckedChange={onChange}
      disabled={disabled}
      aria-label={label}
      className="flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-edge p-0.5 transition-colors duration-150 data-checked:border-white data-checked:bg-white data-disabled:opacity-40"
    >
      <BaseSwitch.Thumb className="size-3.5 rounded-full bg-faint transition-[translate,background-color] duration-150 data-checked:translate-x-4 data-checked:bg-black" />
    </BaseSwitch.Root>
  )
}

export function SwitchField({
  label,
  hint,
  checked,
  onChange,
  disabled,
  error,
}: {
  label: string
  hint?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  error?: string | undefined
}) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div className="grid gap-1">
        <span className={cx('text-sm font-medium', disabled && 'text-faint')}>{label}</span>
        {error ? <p className="text-xs text-fail">{error}</p> : hint ? <div className="max-w-prose text-xs text-faint">{hint}</div> : null}
      </div>
      <Switch label={label} checked={checked} onChange={onChange} disabled={disabled ?? false} />
    </div>
  )
}

export function Checkbox({
  checked,
  partial = false,
  onChange,
  label,
}: {
  checked: boolean
  partial?: boolean
  onChange: (checked: boolean) => void
  label: string
}) {
  return (
    <BaseCheckbox.Root
      checked={checked}
      indeterminate={partial}
      onCheckedChange={onChange}
      aria-label={label}
      onClick={(event) => event.stopPropagation()}
      className="relative flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-edge text-black before:absolute before:-inset-2 hover:border-faint data-checked:border-white data-checked:bg-white data-indeterminate:border-white data-indeterminate:bg-white"
    >
      <BaseCheckbox.Indicator className="flex data-unchecked:hidden">
        {partial ? <span className="h-0.5 w-2 bg-black" /> : <Check size={12} strokeWidth={3} />}
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  )
}

export function Tip({ text, children }: { text: ReactNode; children: ReactElement }) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner sideOffset={6} className="z-60">
          <BaseTooltip.Popup className="max-w-72 rounded-md border border-edge bg-sheet px-2.5 py-1.5 text-xs text-ink shadow-xl shadow-black transition-opacity duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0">
            {text}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  )
}

export const TipProvider = BaseTooltip.Provider

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string
  hint?: ReactNode
  error?: string | null | undefined
  children: (id: string) => ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <div className={cx('grid content-start gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children(id)}
      {error ? <p className="text-xs text-fail">{error}</p> : hint ? <div className="max-w-prose text-xs text-faint">{hint}</div> : null}
    </div>
  )
}

const INPUT =
  'rounded-md border border-edge bg-transparent pl-3 text-sm placeholder:text-faint hover:border-faint focus-visible:outline-offset-0 disabled:text-faint'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      spellCheck={false}
      autoComplete="off"
      className={cx(INPUT, 'pr-3', lacks(className, 'h-') && 'h-9', lacks(className, 'w-') && 'w-full', className)}
      {...props}
    />
  )
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea spellCheck={false} autoComplete="off" className={cx(INPUT, 'block w-full resize-y py-2 pr-3', className)} {...props} />
}

const SPLIT = /[\s,;]+/

export function ListInput({
  id,
  values,
  onChange,
  placeholder,
  problems = [],
  invalid = false,
}: {
  id: string
  values: string[]
  onChange: (values: string[]) => void
  placeholder: string
  problems?: number[]
  invalid?: boolean
}) {
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const add = (text: string) => {
    const fresh = text.split(SPLIT).filter((entry) => entry !== '' && !values.includes(entry))
    if (fresh.length > 0) onChange([...values, ...new Set(fresh)])
    setDraft('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && draft === '' && values.length > 0) onChange(values.slice(0, -1))
    if ((event.key === 'Enter' || event.key === ',' || event.key === ' ') && draft.trim() !== '') {
      event.preventDefault()
      add(draft)
    }
  }
  return (
    <div
      onClick={() => field.current?.focus()}
      className={cx(
        'flex min-h-9 cursor-text flex-wrap items-center gap-1 rounded-md border p-1 hover:border-faint has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ink',
        invalid ? 'border-fail' : 'border-edge',
      )}
    >
      {values.map((value, index) => (
        <span
          key={value}
          className={cx(
            'flex h-6.5 max-w-full items-center gap-0.5 rounded-sm bg-raise pl-2 text-sm',
            problems.includes(index) && 'text-fail',
          )}
        >
          <span className="truncate">{value}</span>
          <button
            type="button"
            aria-label={`${value} entfernen`}
            onClick={() => onChange(values.filter((entry) => entry !== value))}
            className="flex size-6.5 shrink-0 items-center justify-center rounded-sm text-soft hover:text-ink"
          >
            <X size={12} />
          </button>
        </span>
      ))}
      <input
        ref={field}
        id={id}
        value={draft}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="none"
        aria-invalid={invalid}
        placeholder={values.length === 0 ? placeholder : undefined}
        onChange={(event) => (SPLIT.test(event.target.value) ? add(event.target.value) : setDraft(event.target.value))}
        onKeyDown={onKeyDown}
        onBlur={() => draft.trim() !== '' && add(draft)}
        className="h-6.5 min-w-32 flex-1 bg-transparent px-2 text-sm outline-hidden placeholder:text-faint"
      />
    </div>
  )
}

export function SecretInput({ stored, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { stored?: boolean }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input
        spellCheck={false}
        autoComplete="new-password"
        type={shown ? 'text' : 'password'}
        placeholder={stored ? 'Gespeichert, zum Ändern neu eingeben' : undefined}
        className={cx(INPUT, 'h-9 w-full pr-10', className)}
        {...props}
      />
      <button
        type="button"
        aria-label={shown ? 'Verbergen' : 'Anzeigen'}
        onClick={() => setShown(!shown)}
        className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-1 text-faint hover:text-ink"
      >
        {shown ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  )
}

export function FileButton({
  label,
  accept,
  onPick,
  busy = false,
  look = 'line',
}: {
  label: string
  accept?: string
  onPick: (file: File) => void
  busy?: boolean
  look?: Look
}) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={field}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onPick(file)
        }}
      />
      <Button look={look} busy={busy} icon={<Upload size={14} />} onClick={() => field.current?.click()}>
        {label}
      </Button>
    </>
  )
}

export function CopyButton({ text, label = 'Kopieren', className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setDone(false), 1600)
    return () => clearTimeout(timer)
  }, [done])
  return (
    <button
      type="button"
      aria-label={done ? 'Kopiert' : label}
      onClick={(event) => {
        event.stopPropagation()
        navigator.clipboard.writeText(text).then(
          () => setDone(true),
          () => setDone(false),
        )
      }}
      className={cx(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-faint hover:bg-raise hover:text-ink',
        className,
      )}
    >
      {done ? <Check size={14} className="text-ink" /> : <Copy size={14} />}
    </button>
  )
}
