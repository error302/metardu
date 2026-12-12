/**
 * Fieldbook method registry (directive §7.1, §8, §13).
 *
 * One source of truth for the methods a field book can hold. The fieldbook is
 * a journal of survey work, not a levelling form: no method is a default, and
 * a capture-only method must not pretend to have a closure computation.
 *
 * This module is data-only (no React, no icons) so it can be imported by the
 * mobile shell, the desktop workspace, the capture forms and the server.
 */

export type FieldbookMethodId =
  | 'leveling'
  | 'traverse'
  | 'control'
  | 'detail'
  | 'gnss'
  | 'radiation'
  | 'stakeout'

/** A method that computes a book (closure/QA) vs one that only captures observations. */
export type FieldbookMethodFamily = 'book' | 'capture'

/** The row editor a book method uses. Capture methods have no book table. */
export type FieldbookRowKind = 'level' | 'traverse' | 'control'

/** Where a capture-only method sends its observation. */
export type FieldbookCaptureKind = 'instrument' | 'manual' | 'stakeout'

export interface FieldbookMethodDescriptor {
  id: FieldbookMethodId
  label: string
  shortLabel: string
  family: FieldbookMethodFamily
  /** What the method is for, in the surveyor's words. */
  purpose: string
  /** One-line instruction shown above the capture surface. */
  instruction: string
  /** Row editor for book methods; null for capture-only methods. */
  rows: FieldbookRowKind | null
  /** Whether a closure/QA summary is computed for this method. */
  computes: boolean
  /** Destination for capture-only methods; null for book methods. */
  capture: FieldbookCaptureKind | null
  /** Sort order within its section. */
  order: number
}

export const FIELDBOOK_METHODS: readonly FieldbookMethodDescriptor[] = Object.freeze([
  {
    id: 'leveling', label: 'Leveling', shortLabel: 'Level', family: 'book',
    purpose: 'Differential levels, benchmark checks and closure.',
    instruction: 'Enter backsight, intermediate and foresight readings; the closure appears only when a closing RL is supplied.',
    rows: 'level', computes: true, capture: null, order: 10,
  },
  {
    id: 'traverse', label: 'Traverse', shortLabel: 'Traverse', family: 'book',
    purpose: 'Angular/distance traverse with closure adjustment.',
    instruction: 'Enter the start and closing stations, then each leg. An unfixed closing station is reported as not evaluated.',
    rows: 'traverse', computes: true, capture: null, order: 20,
  },
  {
    id: 'control', label: 'Control', shortLabel: 'Control', family: 'book',
    purpose: 'Control setups, orientations and check shots.',
    instruction: 'Keep each setup with its station, orientation and measured check.',
    rows: 'control', computes: true, capture: null, order: 30,
  },
  {
    id: 'detail', label: 'Detail / topo points', shortLabel: 'Detail', family: 'capture',
    purpose: 'Detail and topographic points with feature codes.',
    instruction: 'Capture a point with its code; linework is generated only when the code and order are unambiguous.',
    rows: null, computes: false, capture: 'instrument', order: 40,
  },
  {
    id: 'gnss', label: 'GNSS points', shortLabel: 'GNSS', family: 'capture',
    purpose: 'GNSS occupations with fix quality and antenna height.',
    instruction: 'Confirm the fix quality before saving; a fixed solution alone is not proof of accuracy.',
    rows: null, computes: false, capture: 'instrument', order: 50,
  },
  {
    id: 'radiation', label: 'Radiation', shortLabel: 'Radiation', family: 'capture',
    purpose: 'Radial shots from an occupied station.',
    instruction: 'Enter the occupied station, orientation and each shot.',
    rows: null, computes: false, capture: 'instrument', order: 60,
  },
  {
    id: 'stakeout', label: 'Stakeout', shortLabel: 'Set out', family: 'capture',
    purpose: 'Set out design targets and record measured deviations.',
    instruction: 'Choose the design revision first; a changed design invalidates the target acceptance.',
    rows: null, computes: false, capture: 'stakeout', order: 70,
  },
])

const BY_ID = new Map(FIELDBOOK_METHODS.map(method => [method.id, method]))

export function getFieldbookMethod(id: FieldbookMethodId | string | null | undefined): FieldbookMethodDescriptor | undefined {
  return id ? BY_ID.get(id as FieldbookMethodId) : undefined
}

/** Book methods in display order. */
export function bookMethods(): FieldbookMethodDescriptor[] {
  return FIELDBOOK_METHODS.filter(method => method.family === 'book').sort((a, b) => a.order - b.order)
}

/** Capture-only methods in display order. */
export function captureMethods(): FieldbookMethodDescriptor[] {
  return FIELDBOOK_METHODS.filter(method => method.family === 'capture').sort((a, b) => a.order - b.order)
}

/**
 * There is deliberately no default method: a new book starts with an explicit
 * choice, so levelling is never implied by opening the fieldbook.
 */
export const DEFAULT_NEW_BOOK_METHOD: FieldbookMethodId | null = null
