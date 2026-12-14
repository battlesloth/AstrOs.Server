export interface ScriptData {
  id: string;
  scriptName: string;
  description: string;
  // The playlist editor marks a Script track whose script needs repair (T-038).
  needsRepair: boolean;
}
