import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import type { LeafCategoryOption } from '../lib/api'
import inputStyles from './Input.module.css'
import styles from './CategoryPicker.module.css'

/** Sem acento e minúsculo — "farmacia" acha "Saúde > Farmácia". */
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Escolher categoria digitando (07/12, Luiz: "em vez de ser um dropdown,
 * adicione um campo de busca, assim fica mais fácil encontrar as categorias.
 * Atualize isso onde estiver com esse dropdown"). Componente ÚNICO pra todo
 * lugar que escolhe categoria — substitui o <Select> com a lista inteira.
 *
 * - Digitar filtra pelo caminho inteiro ("Moradia > Itens de Casa"), sem
 *   acento, cada palavra em qualquer ordem ("casa itens" também acha).
 * - ↑/↓ andam na lista, Enter escolhe, Esc fecha sem mudar.
 * - A lista abre num portal (position: fixed) — dentro de tabela/modal com
 *   overflow ela não fica cortada.
 * - `emptyLabel` = opção de limpar (ex: "— sem categoria —"); sem ela, não
 *   dá pra voltar pra vazio (igual ao <option disabled> de antes).
 */
export function CategoryPicker({
  value,
  onChange,
  categories,
  label,
  placeholder = 'Buscar categoria…',
  emptyLabel,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  value: string
  onChange: (id: string) => void
  categories: LeafCategoryOption[]
  label?: string
  placeholder?: string
  emptyLabel?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
}) {
  const selected = categories.find((c) => c.id === value) ?? null
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  const options = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean)
    const hits = words.length ? categories.filter((c) => words.every((w) => norm(c.path).includes(w))) : categories
    return [...(emptyLabel && !words.length ? [{ id: '', path: emptyLabel }] : []), ...hits]
  }, [categories, query, emptyLabel])

  function place() {
    if (inputRef.current) setRect(inputRef.current.getBoundingClientRect())
  }

  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])

  // Fecha ao clicar fora (do campo e da lista).
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      const t = e.target as Node
      if (!inputRef.current?.contains(t) && !listRef.current?.contains(t)) close()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function openList() {
    if (disabled) return
    setQuery('')
    setActive(Math.max(0, options.findIndex((o) => o.id === value)))
    setOpen(true)
  }

  function close() {
    setOpen(false)
    setQuery('')
  }

  function choose(id: string) {
    onChange(id)
    close()
    inputRef.current?.blur()
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      e.preventDefault()
      openList()
      return
    }
    if (!open) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(options.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const o = options[active]
      if (o) choose(o.id)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation() // não fecha o modal junto
      close()
    } else if (e.key === 'Tab') {
      close()
    }
  }

  // Lista abre pra cima quando não cabe embaixo (campo no pé do modal).
  const below = rect ? window.innerHeight - rect.bottom : 0
  const up = rect ? below < 260 && rect.top > below : false
  const maxH = rect ? Math.min(280, Math.max(140, (up ? rect.top : below) - 12)) : 280

  const field = (
    <div className={`${styles.wrap} ${className ?? ''}`}>
      <Search size={14} strokeWidth={2} className={styles.icon} aria-hidden />
      <input
        ref={inputRef}
        className={`${inputStyles.input} ${styles.input}`}
        value={open ? query : selected?.path ?? ''}
        placeholder={open ? selected?.path || placeholder : emptyLabel && !selected ? emptyLabel : placeholder}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          if (!open) setOpen(true)
        }}
        onFocus={openList}
        onClick={() => !open && openList()}
        onKeyDown={onKeyDown}
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={label ? undefined : ariaLabel ?? 'Categoria'}
        title={selected?.path}
        autoComplete="off"
      />
      {open &&
        rect &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            className={styles.list}
            style={{
              left: rect.left,
              width: Math.max(rect.width, 240),
              maxHeight: maxH,
              ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
            }}
          >
            {options.length === 0 && <li className={styles.empty}>Nenhuma categoria com “{query}”</li>}
            {options.map((o, i) => {
              const parts = o.path.split(' > ')
              const leaf = parts.pop()
              return (
                <li
                  key={o.id || '__empty'}
                  data-idx={i}
                  role="option"
                  aria-selected={o.id === value}
                  className={`${styles.option} ${i === active ? styles.active : ''} ${o.id === value ? styles.selected : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    choose(o.id)
                  }}
                >
                  {o.id === '' ? (
                    <span className={styles.parent}>{o.path}</span>
                  ) : (
                    <>
                      {parts.length > 0 && <span className={styles.parent}>{parts.join(' › ')} › </span>}
                      <span>{leaf}</span>
                    </>
                  )}
                </li>
              )
            })}
          </ul>,
          document.body
        )}
    </div>
  )

  if (!label) return field
  return (
    <label className={inputStyles.field}>
      <span className={inputStyles.label}>{label}</span>
      {field}
    </label>
  )
}
