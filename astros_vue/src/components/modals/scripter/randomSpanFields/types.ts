// What an input bound with v-model.number holds: a number, or '' once
// emptied.
export type NumberInput = number | '';

// The Random form as its inputs hold it. A null or emptied maxMove is
// blank. The servo fields are read for a servo span only.
export interface RandomSpanForm {
  start: NumberInput;
  end: NumberInput;
  minGapS: NumberInput;
  maxGapS: NumberInput;
  minPos: NumberInput;
  maxPos: NumberInput;
  minMove: NumberInput;
  maxMove: NumberInput | null;
  speed: NumberInput;
  acceleration: NumberInput;
}

// The hint's numbers: `min`–`max` changes over `lengthS` seconds. `slow`
// adds the note that a slow servo makes fewer.
export interface RandomSpanHint {
  min: number;
  max: number;
  lengthS: number;
  slow: boolean;
}
