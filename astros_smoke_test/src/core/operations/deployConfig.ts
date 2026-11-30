import { SerialMessageType } from '@api/serial/serial_message.js';
import type { ConfigSync } from '@api/models/config/config_sync.js';
import type { Step } from '../runner.js';
import { sendAndAwaitAck } from './_shared.js';

// Sends the 8-field Maestro channel entries (protocol.md § D) straight to the
// serial port, past the server's firmware gate: run it only against boards
// whose firmware has ESP T-010 (1.3.0+). Firmware 1.2.x overwrites its SD
// Maestro config with those entries, then drops every one on parse.
export function deployConfig(sync: ConfigSync): Step {
  return {
    name: 'deployConfig',
    run: ({ transport }) =>
      sendAndAwaitAck(transport, {
        messageType: SerialMessageType.DEPLOY_CONFIG,
        data: sync,
        expectedAckType: SerialMessageType.DEPLOY_CONFIG_ACK,
        expectedNakType: SerialMessageType.DEPLOY_CONFIG_NAK,
      }),
  };
}
