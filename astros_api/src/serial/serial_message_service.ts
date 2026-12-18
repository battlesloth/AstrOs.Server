import { v4 } from 'uuid';
import { logger } from 'src/logger.js';
import { MessageGenerator } from './message_generator.js';
import { MessageHandler } from './message_handler.js';
import { SerialMessageType } from './serial_message.js';
import { SerialWorkerResponseType } from './serial_worker_response.js';
import type {
  ConfigSyncResponse,
  ISerialWorkerResponse,
  NoOpSerialResponse,
  RegistrationResponse,
  ScriptDeployResponse,
} from './serial_worker_response.js';
import { SerialMessageTracker } from './serial_message_tracker.js';
import { MessageHelper } from './message_helper.js';

export class SerialMessageService {
  messageHandler: MessageHandler = new MessageHandler();
  messageGererator: MessageGenerator = new MessageGenerator();

  messageTracker: Map<string, SerialMessageTracker> = new Map<string, SerialMessageTracker>();

  messageTimeoutCallback: (msg: ISerialWorkerResponse) => void;

  constructor(messageTimeoutCallback: (msgId: ISerialWorkerResponse) => void) {
    this.messageTimeoutCallback = messageTimeoutCallback;
  }

  public generateMessage(type: SerialMessageType, data: any): ISerialWorkerResponse {
    const result: ISerialWorkerResponse = {
      type: SerialWorkerResponseType.SEND_SERIAL_MESSAGE,
    };

    const msgId = v4();

    const msg = this.messageGererator.generateMessage(type, msgId, data);
    result.data = msg.msg;

    this.setMessageTimeout(type, msgId, msg.controllers, msg.metaData);

    return result;
  }

  public handleMessage(msg: any): ISerialWorkerResponse {
    let result: ISerialWorkerResponse = {
      type: SerialWorkerResponseType.UNKNOWN,
    };

    if (msg === null || msg === undefined) {
      logger.error('Received null or undefined message');
      return result;
    }
    if (msg.length === 0) {
      logger.error('Received empty message');
      return result;
    }

    const validationResult = this.messageHandler.validateMessage(msg.toString());

    if (!validationResult.valid) {
      logger.error(`Invalid message: ${msg}`);
      return result;
    }

    // POLL_ACK/POLL_NAK are unsolicited and repeat every poll cycle —
    // exempt from the per-message debug log and the tracker update below.
    const isPollMessage =
      validationResult.type === SerialMessageType.POLL_ACK ||
      validationResult.type === SerialMessageType.POLL_NAK;

    if (!isPollMessage) {
      logger.debug(`Received message: ${msg}`);
    }

    switch (validationResult.type) {
      case SerialMessageType.POLL_ACK:
        result = this.messageHandler.handlePollAck(validationResult.data);
        break;
      case SerialMessageType.POLL_NAK:
        result = this.messageHandler.handlePollNak(validationResult.data);
        break;
      case SerialMessageType.REGISTRATION_SYNC_ACK:
        result = this.messageHandler.handleRegistraionSyncAck(validationResult.data);
        break;
      case SerialMessageType.DEPLOY_CONFIG_ACK:
        result = this.messageHandler.handleDeployConfigAck(validationResult.data);
        break;
      case SerialMessageType.DEPLOY_SCRIPT_ACK:
      case SerialMessageType.DEPLOY_SCRIPT_NAK:
        result = this.messageHandler.handleDeployScriptAckNak(
          validationResult.type,
          validationResult.data,
        );
        break;
      case SerialMessageType.RUN_SCRIPT_ACK:
      case SerialMessageType.RUN_SCRIPT_NAK:
        result = this.messageHandler.handleRunScriptAckNak(
          validationResult.type,
          validationResult.data,
        );
        break;
      case SerialMessageType.FW_TRANSFER_BEGIN_ACK:
        result = this.messageHandler.handleFwTransferBeginAck(validationResult.data);
        break;
      case SerialMessageType.FW_CHUNK_ACK:
        result = this.messageHandler.handleFwChunkAck(validationResult.data);
        break;
      case SerialMessageType.FW_CHUNK_NAK:
        result = this.messageHandler.handleFwChunkNak(validationResult.data);
        break;
      case SerialMessageType.FW_TRANSFER_END_ACK:
        result = this.messageHandler.handleFwTransferEndAck(validationResult.data);
        break;
      case SerialMessageType.FW_PROGRESS:
        result = this.messageHandler.handleFwProgress(validationResult.data);
        break;
      case SerialMessageType.FW_DEPLOY_DONE:
        result = this.messageHandler.handleFwDeployDone(validationResult.data);
        break;
      case SerialMessageType.FW_BACKPRESSURE:
        result = this.messageHandler.handleFwBackpressure(validationResult.data);
        break;
      default: {
        // Valid frame, no server-side action. NO_OP keeps the main thread
        // silent; UNKNOWN stays reserved for frames that fail validation
        // (header or payload). NAK-suffixed types are a controller actively
        // reporting a failed operation (e.g. FORMAT_SD_NAK after a wipe
        // attempt) — one-shot responses to user actions, so warn with the
        // payload rather than burying them at debug like the chatty ACKs.
        const typeName = SerialMessageType[validationResult.type];
        if (typeName.endsWith('_NAK')) {
          logger.warn(
            `Unhandled ${typeName} — controller reported failure: ${validationResult.data}`,
          );
        } else {
          logger.debug(`Unhandled serial message type: ${typeName}`);
        }
        result = { type: SerialWorkerResponseType.NO_OP } satisfies NoOpSerialResponse;
        break;
      }
    }

    if (!isPollMessage) {
      this.updateTracker(validationResult.id, result);
    }

    return result;
  }

  updateTracker(id: string, result: ISerialWorkerResponse) {
    if (!this.messageTracker.has(id)) {
      return;
    }

    const tracker = this.messageTracker.get(id);

    if (!tracker) {
      return;
    }

    switch (result.type) {
      case SerialWorkerResponseType.REGISTRATION_SYNC:
        tracker.controllerStatus.set('00:00:00:00:00:00', true);
        break;
      case SerialWorkerResponseType.CONFIG_SYNC:
      case SerialWorkerResponseType.SCRIPT_DEPLOY:
      case SerialWorkerResponseType.SCRIPT_RUN:
        tracker.controllerStatus.set(result.controller.address, true);
        break;
    }

    const vals = Array.from(tracker.controllerStatus.values());
    if (vals.every((v) => v)) {
      this.messageTracker.delete(id);
    }
  }

  setMessageTimeout(
    type: SerialMessageType,
    msgId: string,
    controllers: Array<string>,
    metaData: any,
  ) {
    if (this.messageTracker.has(msgId)) {
      logger.error(`Tracker already exists for message id: ${msgId}`);
      return;
    }

    if (MessageHelper.MessageTimeouts.has(type)) {
      const timeout = MessageHelper.MessageTimeouts.get(type);

      this.messageTracker.set(msgId, new SerialMessageTracker(msgId, type, controllers, metaData));

      setTimeout(() => {
        this.handleTimeout(msgId);
      }, timeout);
    }
  }

  handleTimeout(msgId: string) {
    const tracker = this.messageTracker.get(msgId);

    if (tracker === undefined) {
      logger.debug(`No tracker found for message id: ${msgId}, assume completed`);
      return;
    }

    // A Map serializes as {}, which would hide which controllers stayed silent.
    const controllerStatus = Object.fromEntries(tracker.controllerStatus);
    logger.error(`Timeout for message: ${JSON.stringify({ ...tracker, controllerStatus })}`);

    const result = this.generateFailureResponse(tracker);

    this.messageTracker.delete(msgId);

    for (const response of result) {
      this.messageTimeoutCallback(response);
    }
  }

  generateFailureResponse(tracker: SerialMessageTracker): ISerialWorkerResponse[] {
    const result = new Array<ISerialWorkerResponse>();
    const failed = new Array<string>();

    for (const [key, value] of tracker.controllerStatus) {
      if (!value) {
        failed.push(key);
      }
    }

    switch (tracker.type) {
      case SerialMessageType.REGISTRATION_SYNC:
        result.push({
          type: SerialWorkerResponseType.REGISTRATION_SYNC,
          success: false,
          registrations: [],
        } as RegistrationResponse);
        break;
      case SerialMessageType.DEPLOY_CONFIG:
        for (const controller of failed) {
          const csr = {
            type: SerialWorkerResponseType.CONFIG_SYNC,
            success: false,
            controller: { id: '', name: '', address: controller },
          } as ConfigSyncResponse;
          result.push(csr);
        }
        break;
      case SerialMessageType.DEPLOY_SCRIPT:
        for (const controller of failed) {
          const sdr = {
            type: SerialWorkerResponseType.SCRIPT_DEPLOY,
            success: false,
            scriptId: tracker.metaData,
            controller: { id: '', name: '', address: controller },
          } as ScriptDeployResponse;
          result.push(sdr);
        }
        break;
      default:
        break;
    }

    return result;
  }
}
