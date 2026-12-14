import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosScriptRepairWizard from '../AstrosScriptRepairWizard.vue';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
} from '@/enums';
import type {
  BaseChannel,
  ChannelDetails,
  GpioChannel,
  MaestroChannel,
  ModuleChannelType,
  RepairChoice,
  ScriptChannel,
  ScriptChannelLabel,
  ScriptEvent,
} from '@/models';

const text = enUS.scripter.repair;

// A key missing from enUS.json throws, so every string the wizard shows in
// these tests is known to come from the locale file.
function createTestI18n() {
  return createI18n({
    legacy: false,
    locale: 'enUS',
    fallbackLocale: 'enUS',
    messages: { enUS },
    missing: (_locale, key) => {
      throw new Error(`missing i18n key: ${key}`);
    },
  });
}

// ── Fixtures ────────────────────────────────────────────────────────────

const PLACEHOLDER: BaseChannel = {
  id: '',
  parentId: '',
  channelName: '',
  enabled: false,
  moduleType: ModuleType.NONE,
  moduleSubType: ModuleSubType.NONE,
};

function maestro(channelNumber: number, isServo: boolean, enabled = true): MaestroChannel {
  return {
    id: `maestro-${channelNumber}`,
    parentId: 'board-1',
    channelName: `Channel ${channelNumber}`,
    enabled,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    channelNumber,
    isServo,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    inverted: false,
    releaseMs: 0,
  };
}

const gpio: GpioChannel = {
  id: 'gpio-4',
  parentId: 'loc-core',
  channelName: 'Utility Arm',
  enabled: false,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
  channelNumber: 4,
  defaultHigh: false,
};

function maestroPoint(id: string, time: number, channel?: number): ScriptEvent {
  const event: Record<string, unknown> = {
    isServo: true,
    position: 1500,
    speed: 0,
    acceleration: 0,
  };
  if (channel !== undefined) event.channel = channel;
  return {
    id,
    scriptChannel: 'lane',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime: null,
    event: event as unknown as ScriptEvent['event'],
  };
}

function maestroSpan(id: string, time: number, endTime: number, channel: number): ScriptEvent {
  return {
    ...maestroPoint(id, time, channel),
    endTime,
    event: {
      channel,
      isServo: true,
      minGapMs: 500,
      maxGapMs: 1000,
      minPos: 0,
      maxPos: 100,
      minMove: 0,
      maxMove: null,
      minSpeed: 0,
      maxSpeed: 0,
    },
  };
}

function gpioPoint(id: string, time: number): ScriptEvent {
  return {
    id,
    scriptChannel: 'lane',
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime: null,
    event: { setHigh: true },
  };
}

function label(
  channelName: string,
  locationName: ScriptChannelLabel['locationName'],
  moduleName: string | null,
): ScriptChannelLabel {
  return { channelName, locationName, moduleName };
}

function lane(
  id: string,
  channelType: ScriptChannelType,
  channelState: ScriptChannelState,
  laneLabel: ScriptChannelLabel | null,
  moduleChannel: ModuleChannelType,
  events: ScriptEvent[],
): ScriptChannel {
  return {
    id,
    scriptId: 'script-1',
    channelType,
    parentModuleId: '',
    moduleChannelId: moduleChannel.id,
    moduleChannelType: '',
    moduleChannel,
    maxDuration: 0,
    events: Object.fromEntries(events.map((e) => [e.id, e])),
    label: laneLabel,
    channelState,
  };
}

// a deleted Maestro's servo; its events still carry the channel number
const rightPan = lane(
  'lane-right-pan',
  ScriptChannelType.SERVO,
  ScriptChannelState.Missing,
  label('Right Pan', Location.BODY, 'Body Maestro'),
  PLACEHOLDER,
  [maestroPoint('rp-1', 1, 3), maestroPoint('rp-2', 2, 3)],
);

// a disabled ESP GPIO channel
const utilityArm = lane(
  'lane-utility-arm',
  ScriptChannelType.GPIO,
  ScriptChannelState.Disabled,
  label('Utility Arm', Location.CORE, null),
  gpio,
  [gpioPoint('ua-1', 1), gpioPoint('ua-2', 2), gpioPoint('ua-3', 3)],
);

// a deleted Kangaroo: its label's channelName is the module's name
const periscope = lane(
  'lane-periscope',
  ScriptChannelType.KANGAROO,
  ScriptChannelState.Missing,
  label('Periscope', Location.DOME, 'Periscope'),
  PLACEHOLDER,
  [],
);

// ── Targets ─────────────────────────────────────────────────────────────

function target(id: string, name: string, locationName: string): ChannelDetails {
  return {
    id,
    name,
    locationId: `loc-${locationName}`,
    locationName,
    available: true,
    scriptChannelType: ScriptChannelType.SERVO,
  };
}

const TARGETS = [
  target('t-left', 'Left Tilt 2', 'body'),
  target('t-ch9', 'Channel 9', 'body'),
  target('t-holo', 'Holo Tilt', 'dome'),
];

// what the store's repairTargets gives: the free channels, less the targets
// picked on the other steps
function targetsFrom(list: ChannelDetails[]) {
  return vi.fn((_id: string, exclude: readonly string[]) =>
    list.filter((d) => !exclude.includes(d.id)),
  );
}

// ── Mounting and finding ────────────────────────────────────────────────

let wrapper: VueWrapper | undefined;

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});

function mountWizard(
  channels: ScriptChannel[],
  targetsFor: (id: string, exclude: readonly string[]) => ChannelDetails[] = targetsFrom(TARGETS),
) {
  wrapper = mount(AstrosScriptRepairWizard, {
    props: { scriptName: 'Greeting', channels, targetsFor },
    global: { plugins: [createTestI18n()] },
    attachTo: document.body,
  });
  return wrapper;
}

const find = (w: VueWrapper, id: string) => w.find(`[data-testid="${id}"]`);
const heading = (w: VueWrapper) => find(w, 'repair-step-heading').text();
const counter = (w: VueWrapper) => find(w, 'repair-counter').text();

async function click(w: VueWrapper, id: string) {
  await find(w, id).trigger('click');
  await nextTick();
}

// A real click's detail counts the clicks in a row (2 for a double click's
// second); a key press on a button clicks it with detail 0. VTU's trigger
// can't set it.
async function clickNth(w: VueWrapper, id: string, detail: number) {
  find(w, id).element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
  await nextTick();
}

async function pick(w: VueWrapper, targetId: string) {
  await find(w, 'repair-target-select').setValue(targetId);
}

async function reassign(w: VueWrapper, targetId: string) {
  await pick(w, targetId);
  await click(w, 'repair-reassign');
}

// ── Tests ───────────────────────────────────────────────────────────────

describe('AstrosScriptRepairWizard', () => {
  describe('the dialog', () => {
    it('is a modal dialog labelled by its "Fix" heading, which names the script', () => {
      const w = mountWizard([rightPan]);

      const dialog = w.find('[role="dialog"]');
      expect(dialog.attributes('aria-modal')).toBe('true');
      const title = w.find(`#${dialog.attributes('aria-labelledby')}`);
      expect(title.exists()).toBe(true);
      expect(title.text()).toBe('Fix “Greeting”');
    });

    it('shows one step per channel, in the order given, counting "n of m", then the summary', async () => {
      const w = mountWizard([rightPan, utilityArm, periscope]);

      expect(counter(w)).toBe('1 of 3');
      expect(heading(w)).toBe('Right Pan · body · Body Maestro ch 3');

      await click(w, 'repair-remove');
      expect(counter(w)).toBe('2 of 3');
      expect(heading(w)).toBe('Utility Arm · core');

      await click(w, 'repair-remove');
      expect(counter(w)).toBe('3 of 3');
      expect(heading(w)).toBe('Periscope · dome');

      await click(w, 'repair-remove');
      expect(counter(w)).toBe(text.review);
      expect(heading(w)).toBe(text.summary.heading);
    });

    // The T-036 Contract: every control has an accessible name (CLAUDE.md
    // a11y), today its visible text; an icon-only button without an
    // aria-label would fail.
    it('names every control: Reassign, Remove and Cancel on a step, Back and Apply on the summary', async () => {
      const name = (id: string) => {
        const el = find(w, id).element as HTMLElement;
        const labelledBy = el.getAttribute('aria-labelledby');
        if (labelledBy) {
          return labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
            .join(' ');
        }
        return (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
      };
      const w = mountWizard([rightPan]);

      expect(name('repair-reassign')).toBe(text.reassign);
      expect(name('repair-remove')).toBe(text.remove);
      expect(name('repair-cancel')).toBe(text.cancel);

      await click(w, 'repair-remove');

      expect(name('repair-back')).toBe(text.back);
      expect(name('repair-apply')).toBe(text.apply);
      expect(name('repair-cancel')).toBe(text.cancel);
    });
  });

  describe('the channel heading', () => {
    it.each([
      [
        'a Maestro channel numbered from its events, when its module is gone',
        rightPan,
        'Right Pan · body · Body Maestro ch 3',
      ],
      ['a GPIO channel, which has no module name', utilityArm, 'Utility Arm · core'],
      ['a module name equal to the channel name, left out', periscope, 'Periscope · dome'],
      [
        'a Maestro channel numbered from its channel, while it exists',
        lane(
          'lane-tilt',
          ScriptChannelType.SERVO,
          ScriptChannelState.TypeChanged,
          label('Left Tilt', Location.BODY, 'Body Maestro'),
          maestro(5, false),
          [maestroPoint('lt-1', 1, 5)],
        ),
        'Left Tilt · body · Body Maestro ch 5',
      ],
      [
        'an empty channel name, shown as <No Name>',
        lane(
          'lane-unnamed',
          ScriptChannelType.SERVO,
          ScriptChannelState.Disabled,
          label('', Location.CORE, 'Core Maestro'),
          maestro(2, true, false),
          [],
        ),
        '<No Name> · core · Core Maestro ch 2',
      ],
      [
        'a gone Maestro channel whose events carry no number',
        lane(
          'lane-pie',
          ScriptChannelType.SERVO,
          ScriptChannelState.Missing,
          label('Pie Panel', Location.DOME, 'Dome Maestro'),
          PLACEHOLDER,
          [maestroPoint('pp-1', 1)],
        ),
        'Pie Panel · dome · Dome Maestro',
      ],
      [
        'Maestro channel 0, while it exists',
        lane(
          'lane-relay',
          ScriptChannelType.GPIO,
          ScriptChannelState.TypeChanged,
          label('CH 1 Relay', Location.BODY, 'Maestro'),
          maestro(0, true),
          [],
        ),
        'CH 1 Relay · body · Maestro ch 0',
      ],
      [
        'Maestro channel 0 from its events, when its module is gone',
        lane(
          'lane-zero',
          ScriptChannelType.SERVO,
          ScriptChannelState.Missing,
          label('Dome Pan', Location.DOME, 'Dome Maestro'),
          PLACEHOLDER,
          [maestroPoint('z-1', 1, 0)],
        ),
        'Dome Pan · dome · Dome Maestro ch 0',
      ],
      [
        'no location',
        lane(
          'lane-noloc',
          ScriptChannelType.GPIO,
          ScriptChannelState.Missing,
          label('Lights', null, null),
          PLACEHOLDER,
          [],
        ),
        'Lights',
      ],
    ])('names %s', (_case, channel, expected) => {
      const w = mountWizard([channel]);

      expect(heading(w)).toBe(expected);
    });
  });

  describe('a channel with no label', () => {
    const unnamed = lane(
      'lane-no-label',
      ScriptChannelType.SERVO,
      ScriptChannelState.Missing,
      null,
      PLACEHOLDER,
      [maestroSpan('nl-2', 2, 8, 7), maestroPoint('nl-1', 0.5, 7)],
    );

    it('is headed by its type and the Maestro channel number from its events', () => {
      const w = mountWizard([unnamed]);

      expect(heading(w)).toBe('Servo channel · Maestro ch 7');
    });

    it('lists its event times, earliest first, a span as start–end', () => {
      const w = mountWizard([unnamed]);

      const times = w.findAll('[data-testid="repair-event-times"] li').map((li) => li.text());
      expect(times).toEqual(['0.5 s', '2.0–8.0 s']);
    });

    it('is headed by its type alone when no event carries a channel number', () => {
      const w = mountWizard([
        lane(
          'lane-gpio-no-label',
          ScriptChannelType.GPIO,
          ScriptChannelState.Missing,
          null,
          PLACEHOLDER,
          [gpioPoint('g-1', 1)],
        ),
      ]);

      expect(heading(w)).toBe(text.fallback_name.gpio);
    });

    it.each([
      ['NONE', ScriptChannelType.NONE, text.fallback_name.none],
      ['SERVO', ScriptChannelType.SERVO, text.fallback_name.servo],
      ['GPIO', ScriptChannelType.GPIO, text.fallback_name.gpio],
      ['AUDIO', ScriptChannelType.AUDIO, text.fallback_name.audio],
      ['GENERIC_I2C', ScriptChannelType.GENERIC_I2C, text.fallback_name.i2c],
      ['GENERIC_UART', ScriptChannelType.GENERIC_UART, text.fallback_name.serial],
      ['KANGAROO', ScriptChannelType.KANGAROO, text.fallback_name.kangaroo],
    ])('is headed by its type, %s, with no events', (_name, channelType, expected) => {
      const w = mountWizard([
        lane('lane-bare', channelType, ScriptChannelState.Missing, null, PLACEHOLDER, []),
      ]);

      expect(heading(w)).toBe(expected);
    });

    it('is headed "Maestro ch 0" when its events name channel 0', () => {
      const w = mountWizard([
        lane(
          'lane-zero-nl',
          ScriptChannelType.SERVO,
          ScriptChannelState.Missing,
          null,
          PLACEHOLDER,
          [maestroPoint('z-1', 1, 0)],
        ),
      ]);

      expect(heading(w)).toBe('Servo channel · Maestro ch 0');
    });

    it('lists no event times when it has no events', () => {
      const w = mountWizard([
        lane(
          'lane-empty',
          ScriptChannelType.SERVO,
          ScriptChannelState.Missing,
          null,
          PLACEHOLDER,
          [],
        ),
      ]);

      expect(find(w, 'repair-event-times').exists()).toBe(false);
    });

    it('lists an event with no endTime as a point', () => {
      const { endTime: _omitted, ...point } = maestroPoint('np-1', 1, 7);
      const w = mountWizard([
        lane(
          'lane-no-end',
          ScriptChannelType.SERVO,
          ScriptChannelState.Missing,
          null,
          PLACEHOLDER,
          [point as ScriptEvent],
        ),
      ]);

      const times = w.findAll('[data-testid="repair-event-times"] li').map((li) => li.text());
      expect(times).toEqual(['1.0 s']);
    });

    it('survives a Maestro event whose payload is null (a hand edit): no number from it', () => {
      const broken = { ...maestroPoint('null-1', 1, 4), event: null } as unknown as ScriptEvent;
      const w = mountWizard([
        lane('lane-null', ScriptChannelType.SERVO, ScriptChannelState.Missing, null, PLACEHOLDER, [
          broken,
          maestroPoint('ok-1', 2, 6),
        ]),
      ]);

      expect(heading(w)).toBe('Servo channel · Maestro ch 6');
    });

    it('lists no event times for a channel with a label', () => {
      const w = mountWizard([rightPan]);

      expect(find(w, 'repair-event-times').exists()).toBe(false);
    });
  });

  describe('why the channel needs repair', () => {
    it.each([
      ['disabled', utilityArm, text.state.disabled, text.why.disabled],
      ['missing, with a label', rightPan, text.state.missing, text.why.missing],
      [
        'missing, with no label',
        lane('lane-x', ScriptChannelType.SERVO, ScriptChannelState.Missing, null, PLACEHOLDER, []),
        text.state.missing,
        text.why.missing_no_label,
      ],
      [
        'a servo lane on a channel now digital',
        lane(
          'lane-y',
          ScriptChannelType.SERVO,
          ScriptChannelState.TypeChanged,
          label('Left Tilt', Location.BODY, 'Body Maestro'),
          maestro(5, false),
          [],
        ),
        text.state.type_changed,
        text.why.servo_to_digital,
      ],
      [
        'a digital lane on a channel now a servo',
        lane(
          'lane-z',
          ScriptChannelType.GPIO,
          ScriptChannelState.TypeChanged,
          label('Relay', Location.BODY, 'Body Maestro'),
          maestro(6, true),
          [],
        ),
        text.state.type_changed,
        text.why.digital_to_servo,
      ],
      [
        'a state this version doesn’t know',
        lane(
          'lane-w',
          ScriptChannelType.SERVO,
          'renamed' as unknown as ScriptChannelState,
          label('Left Tilt', Location.BODY, 'Body Maestro'),
          maestro(5, true),
          [],
        ),
        text.state.unknown,
        text.why.unknown,
      ],
    ])('says why for %s', (_case, channel, badge, why) => {
      const w = mountWizard([channel]);

      expect(find(w, 'repair-state').text()).toBe(badge);
      expect(find(w, 'repair-why').text()).toBe(why);
    });

    it.each([
      ['disabled: amber', ScriptChannelState.Disabled, 'badge-warning'],
      ['missing: pink', ScriptChannelState.Missing, 'badge-error'],
      ['type changed: blue', ScriptChannelState.TypeChanged, 'badge-info'],
      ['unknown: neutral (dark)', 'renamed' as unknown as ScriptChannelState, 'badge-neutral'],
    ])('colours the badge for %s', (_case, channelState, badgeClass) => {
      const w = mountWizard([
        lane('lane-c', ScriptChannelType.SERVO, channelState, null, PLACEHOLDER, []),
      ]);

      expect(find(w, 'repair-state').classes()).toContain(badgeClass);
    });

    it('counts the channel’s events', () => {
      expect(find(mountWizard([utilityArm]), 'repair-event-count').text()).toBe('3 events');
      wrapper!.unmount();
      expect(find(mountWizard([periscope]), 'repair-event-count').text()).toBe('0 events');
      wrapper!.unmount();
      const one = lane(
        'lane-one',
        ScriptChannelType.GPIO,
        ScriptChannelState.Disabled,
        null,
        gpio,
        [gpioPoint('o-1', 1)],
      );
      expect(find(mountWizard([one]), 'repair-event-count').text()).toBe('1 event');
    });
  });

  describe('Reassign', () => {
    it('offers the channel’s targets, each with its location, from targetsFor', () => {
      const targetsFor = targetsFrom([...TARGETS, target('t-bare', 'Spare', '')]);
      const w = mountWizard([rightPan], targetsFor);

      expect(targetsFor).toHaveBeenCalledWith('lane-right-pan', []);
      const options = w
        .findAll('[data-testid="repair-target-select"] option')
        .filter((o) => o.attributes('value') !== '')
        .map((o) => o.text());
      expect(options).toEqual([
        'Left Tilt 2 (body)',
        'Channel 9 (body)',
        'Holo Tilt (dome)',
        'Spare',
      ]);
    });

    it('labels the select', () => {
      const w = mountWizard([rightPan]);

      const select = find(w, 'repair-target-select');
      const lbl = w.find(`label[for="${select.attributes('id')}"]`);
      expect(lbl.text()).toBe(text.reassign_to);
    });

    it('is disabled until a target is chosen', async () => {
      const w = mountWizard([rightPan]);

      expect(find(w, 'repair-reassign').attributes('disabled')).toBeDefined();
      await pick(w, 't-ch9');
      expect(find(w, 'repair-reassign').attributes('disabled')).toBeUndefined();
    });

    it('records the pick and moves on, and no other step is offered it', async () => {
      const targetsFor = targetsFrom(TARGETS);
      const w = mountWizard([rightPan, utilityArm, periscope], targetsFor);

      await reassign(w, 't-ch9');
      expect(heading(w)).toBe('Utility Arm · core');
      expect(targetsFor).toHaveBeenLastCalledWith('lane-utility-arm', ['t-ch9']);

      await reassign(w, 't-holo');
      expect(targetsFor).toHaveBeenLastCalledWith('lane-periscope', ['t-ch9', 't-holo']);
    });

    it('offers a step its own pick again, less the other steps’ picks, after Back', async () => {
      const targetsFor = targetsFrom(TARGETS);
      const w = mountWizard([rightPan, utilityArm], targetsFor);

      await reassign(w, 't-ch9');
      await reassign(w, 't-holo');
      await click(w, 'repair-back');

      expect(heading(w)).toBe('Utility Arm · core');
      expect(targetsFor).toHaveBeenLastCalledWith('lane-utility-arm', ['t-ch9']);
    });
  });

  describe('a later step’s pick', () => {
    it('is not offered on an earlier step, after Back', async () => {
      const targetsFor = targetsFrom(TARGETS);
      const w = mountWizard([rightPan, utilityArm, periscope], targetsFor);

      await reassign(w, 't-ch9');
      await reassign(w, 't-holo');
      await click(w, 'repair-back');
      await click(w, 'repair-back');

      expect(heading(w)).toBe('Right Pan · body · Body Maestro ch 3');
      expect(targetsFor).toHaveBeenLastCalledWith('lane-right-pan', ['t-holo']);
      const options = w
        .findAll('[data-testid="repair-target-select"] option')
        .map((o) => o.attributes('value'));
      expect(options).toEqual(['', 't-left', 't-ch9']);
    });
  });

  describe('every target picked on another step', () => {
    it('leaves only Remove, until that pick is undone', async () => {
      const w = mountWizard([rightPan, utilityArm], targetsFrom([TARGETS[0]!]));

      await reassign(w, 't-left');
      expect(find(w, 'repair-no-target').exists()).toBe(true);
      expect(find(w, 'repair-target-select').exists()).toBe(false);

      await click(w, 'repair-back');
      await click(w, 'repair-remove');

      expect(heading(w)).toBe('Utility Arm · core');
      expect(find(w, 'repair-no-target').exists()).toBe(false);
      const options = w
        .findAll('[data-testid="repair-target-select"] option')
        .map((o) => o.attributes('value'));
      expect(options).toEqual(['', 't-left']);
    });
  });

  describe('no free target', () => {
    it('says so, as a status, and offers only Remove', () => {
      const w = mountWizard([periscope], targetsFrom([]));

      const status = find(w, 'repair-no-target');
      expect(status.attributes('role')).toBe('status');
      expect(status.text()).toBe(text.no_target.replace('{kind}', text.kind.kangaroo));
      expect(find(w, 'repair-target-select').exists()).toBe(false);
      expect(find(w, 'repair-reassign').exists()).toBe(false);
      expect(find(w, 'repair-or').exists()).toBe(false);
      expect(find(w, 'repair-remove').exists()).toBe(true);
    });

    it('sets Reassign apart from Remove with "or" when there is a target', () => {
      const w = mountWizard([periscope]);

      expect(find(w, 'repair-or').text()).toBe(text.or);
    });
  });

  describe('Remove', () => {
    it('says how many events it removes', () => {
      const w = mountWizard([utilityArm]);

      expect(find(w, 'repair-remove-hint').text()).toBe('Removes 3 events from the script.');
    });

    it('records one step for a double click: its second click, on the next step’s button, is ignored', async () => {
      const w = mountWizard([rightPan, utilityArm, periscope]);

      await clickNth(w, 'repair-remove', 1);
      await clickNth(w, 'repair-remove', 2);

      expect(counter(w)).toBe('2 of 3');
      expect(find(w, 'repair-chosen').exists()).toBe(false);
    });

    it('records a step for each separate click, and for a key press (detail 0)', async () => {
      const w = mountWizard([rightPan, utilityArm, periscope]);

      await clickNth(w, 'repair-remove', 1);
      await clickNth(w, 'repair-remove', 0);

      expect(counter(w)).toBe('3 of 3');
    });
  });

  describe('Back', () => {
    it('is not offered on the first step', () => {
      const w = mountWizard([rightPan, utilityArm]);

      expect(find(w, 'repair-back').exists()).toBe(false);
    });

    it('returns to the previous step with its pick selected, and the pick can be changed', async () => {
      const w = mountWizard([rightPan, utilityArm]);

      await reassign(w, 't-ch9');
      // the next step starts with nothing picked; a pick left there unrecorded
      // is dropped by Back (else step 1 couldn't be given t-holo below)
      expect((find(w, 'repair-target-select').element as HTMLSelectElement).value).toBe('');
      expect(find(w, 'repair-reassign').attributes('disabled')).toBeDefined();
      await pick(w, 't-holo');
      await click(w, 'repair-back');

      expect(heading(w)).toBe('Right Pan · body · Body Maestro ch 3');
      expect((find(w, 'repair-target-select').element as HTMLSelectElement).value).toBe('t-ch9');
      expect(find(w, 'repair-chosen').text()).toBe('Your choice: Reassign to Channel 9 (body)');

      await reassign(w, 't-holo');
      await click(w, 'repair-remove');
      await click(w, 'repair-apply');

      expect(w.emitted('apply')![0]![0]).toEqual([
        { scriptChannelId: 'lane-right-pan', action: 'reassign', resourceId: 't-holo' },
        { scriptChannelId: 'lane-utility-arm', action: 'remove' },
      ]);
    });

    it('shows a recorded Remove', async () => {
      const w = mountWizard([rightPan, utilityArm]);

      await click(w, 'repair-remove');
      await click(w, 'repair-back');

      expect(find(w, 'repair-chosen').text()).toBe('Your choice: Remove, 2 events');
    });

    it('leaves the summary for the last step', async () => {
      const w = mountWizard([rightPan, utilityArm]);

      await click(w, 'repair-remove');
      await click(w, 'repair-remove');
      await click(w, 'repair-back');

      expect(heading(w)).toBe('Utility Arm · core');
      expect(counter(w)).toBe('2 of 2');
    });
  });

  describe('Cancel', () => {
    it('emits cancel from a step', async () => {
      const w = mountWizard([rightPan, utilityArm]);

      await click(w, 'repair-cancel');

      expect(w.emitted('cancel')).toHaveLength(1);
      expect(w.emitted('apply')).toBeUndefined();
    });

    it('emits cancel from the summary', async () => {
      const w = mountWizard([rightPan]);

      await click(w, 'repair-remove');
      await click(w, 'repair-cancel');

      expect(w.emitted('cancel')).toHaveLength(1);
      expect(w.emitted('apply')).toBeUndefined();
    });
  });

  describe('the summary', () => {
    it('is the only place Apply is offered', async () => {
      const w = mountWizard([rightPan, utilityArm]);

      expect(find(w, 'repair-apply').exists()).toBe(false);
      await click(w, 'repair-remove');
      expect(find(w, 'repair-apply').exists()).toBe(false);
      await click(w, 'repair-remove');
      expect(find(w, 'repair-apply').exists()).toBe(true);
      await click(w, 'repair-back');
      expect(find(w, 'repair-apply').exists()).toBe(false);
    });

    it('lists each channel with its choice', async () => {
      const w = mountWizard([rightPan, utilityArm, periscope]);

      await reassign(w, 't-ch9');
      await click(w, 'repair-remove');
      await click(w, 'repair-remove');

      const rows = w
        .findAll('[data-testid="repair-summary-row"]')
        .map((r) => [
          r.find('[data-testid="repair-summary-channel"]').text(),
          r.find('[data-testid="repair-summary-choice"]').text(),
        ]);
      expect(rows).toEqual([
        ['Right Pan · body · Body Maestro ch 3', 'Reassign to Channel 9 (body)'],
        ['Utility Arm · core', 'Remove, 3 events'],
        ['Periscope · dome', 'Remove, 0 events'],
      ]);
    });

    it('emits apply with one choice per channel, in order', async () => {
      const w = mountWizard([rightPan, utilityArm, periscope]);

      await reassign(w, 't-ch9');
      await click(w, 'repair-remove');
      await reassign(w, 't-left');
      await click(w, 'repair-apply');

      const expected: RepairChoice[] = [
        { scriptChannelId: 'lane-right-pan', action: 'reassign', resourceId: 't-ch9' },
        { scriptChannelId: 'lane-utility-arm', action: 'remove' },
        { scriptChannelId: 'lane-periscope', action: 'reassign', resourceId: 't-left' },
      ];
      expect(w.emitted('apply')).toEqual([[expected]]);
    });

    it('emits apply once for a double click that lands before the button is disabled', async () => {
      const w = mountWizard([rightPan]);

      await click(w, 'repair-remove');
      const button = find(w, 'repair-apply').element as HTMLButtonElement;
      button.click();
      button.click();
      await nextTick();

      expect(w.emitted('apply')).toHaveLength(1);
    });

    it('disables Apply on its first click, until the summary is entered again', async () => {
      const w = mountWizard([rightPan]);

      await click(w, 'repair-remove');
      await click(w, 'repair-apply');
      expect(find(w, 'repair-apply').attributes('disabled')).toBeDefined();
      await click(w, 'repair-apply');
      expect(w.emitted('apply')).toHaveLength(1);

      await click(w, 'repair-back');
      await click(w, 'repair-remove');
      expect(find(w, 'repair-apply').attributes('disabled')).toBeUndefined();
      await click(w, 'repair-apply');
      expect(w.emitted('apply')).toHaveLength(2);
    });
  });

  describe('focus', () => {
    it('starts on the first step’s heading, and moves to each new step’s heading', async () => {
      const w = mountWizard([rightPan, utilityArm]);
      await nextTick();

      expect(document.activeElement).toBe(find(w, 'repair-step-heading').element);

      await click(w, 'repair-remove');
      await nextTick();
      expect(document.activeElement?.textContent).toBe('Utility Arm · core');

      await click(w, 'repair-remove');
      await nextTick();
      expect(document.activeElement?.textContent).toBe(text.summary.heading);

      await click(w, 'repair-back');
      await nextTick();
      expect(document.activeElement?.textContent).toBe('Utility Arm · core');
    });
  });
});
