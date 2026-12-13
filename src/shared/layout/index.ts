export {
  CUT_LINE_Y,
  PHOTOS_PER_ROUND,
  PHOTO_INDEXES,
  type PhotoIndex,
  type Slot,
} from './types'
export { boxToSlot, defaultFixedBoxes, fixedBox, guideBoxes, photoInBox, slotOnBox, slotToBox, type GuideBox } from './guides'
export { CLIENT_BOX_BLEED, CLIENT_BOX_RADIUS, TWO_STRIPS_CLIENT_BOXES, TWO_STRIPS_SEED, SEED_BOXES, migrateTwoStrips } from './seed'
export {
  DEFAULT_FRAMING,
  FRAMING_ROTATION_RANGE,
  ZOOM_RANGE,
  clampFraming,
  isDefaultFraming,
  clipToSheet,
  nearestQuarterTurn,
  normalizeAngle,
  planSlot,
  photoPlacement,
  photoPlacementCss,
  slotBounds,
  slotCenter,
  type Framing,
  type PhotoPlacement,
  type Rect,
  type PhotoSlot,
  type SlotPlan,
} from './geometry'
export {
  HANDLE_SIGNS,
  MIN_SLOT_SIZE,
  RESIZE_HANDLES,
  angleTowards,
  crossesCutLine,
  moveSlot,
  resizeSlot,
  rotateVector,
  roundSlot,
  type ResizeHandle,
} from './gesture'
export { ANGLE_SNAP_TOLERANCE, SNAP_TOLERANCE, alignmentGuides, snapAngle, snapMove, snapResize, snapTargets, type AlignmentGuides, type SnapOptions, type SnapTargets } from './snap'
export { ASSUMED_PHOTO, FRAMING_PAN_STEP, FRAMING_ROTATION_SNAP, moveFramingVertical, panFraming, pinchFraming, rotateFraming, turnFraming, wheelZoomFactor, zoomFraming } from './framing'
