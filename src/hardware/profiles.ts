export interface HardwareProfile {
  model: string;
  productId: string;
  screenWidth: number;
  screenHeight: number;
  visibleX: [number, number];
  cols: number;
  rows: number;
  dials: string[];
  buttons: (number | string)[];
}

export const PROFILES: Record<string, HardwareProfile> = {
  '0006': {
    model: 'Loupedeck Live S',
    productId: '0006',
    screenWidth: 480,
    screenHeight: 270,
    visibleX: [15, 465],
    cols: 5,
    rows: 3,
    dials: ['knobTL', 'knobCL'],
    buttons: [0, 1, 2, 3],
  },
  '0004': {
    model: 'Loupedeck Live',
    productId: '0004',
    screenWidth: 360,
    screenHeight: 270,
    visibleX: [0, 360],
    cols: 4,
    rows: 3,
    dials: ['knobTL', 'knobCL', 'knobBL', 'knobTR', 'knobCR', 'knobBR'],
    buttons: [0, 1, 2, 3, 4, 5, 6, 7],
  },
  '0d06': {
    model: 'Razer Stream Controller',
    productId: '0d06',
    screenWidth: 360,
    screenHeight: 270,
    visibleX: [0, 360],
    cols: 4,
    rows: 3,
    dials: ['knobTL', 'knobCL', 'knobBL', 'knobTR', 'knobCR', 'knobBR'],
    buttons: [0, 1, 2, 3, 4, 5, 6, 7],
  },
  '0003': {
    model: 'Loupedeck CT',
    productId: '0003',
    screenWidth: 360,
    screenHeight: 270,
    visibleX: [0, 360],
    cols: 4,
    rows: 3,
    dials: ['knobTL', 'knobCL', 'knobBL', 'knobTR', 'knobCR', 'knobBR'],
    buttons: [0, 1, 2, 3, 4, 5, 6, 7],
  },
};

export const DEFAULT_VIRTUAL_PROFILE: HardwareProfile = PROFILES['0006'];
