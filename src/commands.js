import convert from 'color-convert'
import controlsCommon from './tables/controls-common.js'
import controls3200 from './tables/controls-3200.js'

export const getControlSections = (modelId) =>
	modelId === 'se3200' ? controls3200.GET_SET_CMD_3200 : controlsCommon.GET_SET_CMD_COMMON

const u32 = (value) => {
	const buffer = Buffer.alloc(4)
	buffer.writeUInt32LE(Number(value) >>> 0, 0)
	return buffer
}

/** Calculates the packet size and prepends it (the size includes its own 4 bytes) */
export const prependPacketSize = (cmd) => Buffer.concat([u32(cmd.length + 4), cmd])

const find = (list, id) => list?.find((element) => element.id === String(id))

const TRANS_TOGGLES = {
	'NORM REV': 'normrev_state',
	REV: 'rev_state',
	'TRANS PVW': 'preview_state',
	BACKGROUND: 'bgnd_state',
	'KEY PRIORITY': 'keypriority_state',
}

const AUDIO_TOGGLES = {
	'SDI 1 Audio': 'audio_sdi1',
	'SDI 2 Audio': 'audio_sdi2',
	'SDI 3 Audio': 'audio_sdi3',
	'SDI 4 Audio': 'audio_sdi4',
	'SDI 5 Audio': 'audio_sdi5',
	'SDI 6 Audio': 'audio_sdi6',
	'HDMI 1 Audio': 'audio_hdmi1',
	'HDMI 2 Audio': 'audio_hdmi2',
	'HDMI 3 Audio': 'audio_hdmi3',
}

/** 'DSK 1 PGM' -> { name: 'dsk1', bus: 'PGM' } */
export function parseKeyerLabel(label) {
	const match = /^(DSK|KEY|P-in-P) ?(\d)? (PGM|PVW)$/.exec(label)
	if (!match) return null
	const name = match[1] === 'P-in-P' ? 'pip' : `${match[1].toLowerCase()}${match[2]}`
	return { name, bus: match[3] }
}

function keyerCommand(element, state) {
	const cmd = Buffer.from(element.cmd)
	const keyer = parseKeyerLabel(element.label)
	let setOn = true

	if (keyer) {
		const pgm = state[`${keyer.name}_pgm_state`]
		const pvw = state[`${keyer.name}_pvw_state`]
		if (keyer.bus === 'PGM') {
			// PGM commands also carry the transition enable flag at byte 16
			if (pgm == 1) {
				setOn = false
				cmd[16] = pvw == 1 ? 1 : 0
			} else {
				cmd[16] = pvw == 1 ? 0 : 1
			}
		} else {
			if (pvw == 1) setOn = false
			if (pgm == 1) setOn = pvw == 1
		}
	}

	cmd[8] = setOn ? 1 : 0
	return cmd
}

function busMatteCommand(modelId, color) {
	const rgb = Number(color)
	const hsv = convert.rgb.hsv((rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff)
	const controls = getControlSections(modelId)[2].controls
	const parts = ['HUE', 'SAT', 'LUMA'].map((name, index) => {
		const control = controls.find((c) => c.label === `SWITCHER_BUS_MATTE_${name}`)
		if (!control) return null
		const part = Buffer.alloc(8)
		part.writeUInt16LE(control.id, 0)
		part.writeUInt16LE(2, 2)
		part.writeFloatLE(hsv[index], 4)
		return part
	})
	if (parts.includes(null)) return undefined
	return Buffer.concat([u32(1), ...parts])
}

/**
 * Build the command for an action, without the packet size prefix.
 * Returns undefined when nothing must be sent.
 */
export function buildCommand(model, actionId, options, state) {
	const legacy = model.legacy_dvip

	if (actionId.startsWith('switch_')) {
		const bus = actionId.slice('switch_'.length)
		return find(model[bus], options[actionId.replace('_', '')])?.cmd
	}

	switch (actionId) {
		case 'trans': {
			const element = find(model.trans, options.trans)
			if (!element || legacy) return element?.cmd
			const cmd = Buffer.from(element.cmd)
			// Sending Auto while it runs stops it
			if (element.label === 'Auto' && state.me_trans_state == 2) cmd[8] = 0
			if (element.label === 'DSK Auto' && state.dsk_trans_state == 2) cmd[8] = 0
			return cmd
		}
		case 'trans_btn': {
			const element = find(model.trans_btn, options.trans)
			if (!element) return undefined
			const key = TRANS_TOGGLES[element.label]
			if (!key) return element.cmd
			return Buffer.concat([element.cmd, u32(state[key] == 1 ? 0 : 1)])
		}
		case 'ftb': {
			const element = find(model.ftb, options.ftb)
			if (!element || legacy) return element?.cmd
			if (element.label === 'FTB ENABLE') {
				return Buffer.concat([element.cmd, u32(state.ftbenable_state == 1 ? 0 : 1)])
			}
			// Sending FTB while disabled would trigger a transition when it is re-enabled
			if (element.label === 'FTB' && state.ftbenable_state == 0) return undefined
			const cmd = Buffer.from(element.cmd)
			if (element.label === 'FTB' && state.ftb_trans_state == 2) cmd[8] = 0
			return cmd
		}
		case 'keyer': {
			const element = find(model.keyer, options.keyer)
			if (!element || legacy) return element?.cmd
			return keyerCommand(element, state)
		}
		case 'audio': {
			const element = find(model.audio, options.audio)
			if (!element || legacy) return element?.cmd
			if (element.label === 'External Audio') {
				return Buffer.concat([element.cmd, u32(state.audio_mode > 0 ? 0 : 2)])
			}
			const key = AUDIO_TOGGLES[element.label]
			if (!key) return element.cmd
			return Buffer.concat([element.cmd, u32(state[key] == 1 ? 0 : 1)])
		}
		case 'loaduser':
		case 'saveuser': {
			const cmd = Buffer.from([
				1,
				0,
				0,
				0,
				0,
				0,
				8,
				0,
				0,
				0,
				0,
				0,
				1,
				0,
				8,
				0,
				actionId === 'loaduser' ? 1 : 2,
				0,
				0,
				0,
			])
			cmd.writeUInt16LE(Number(options.userid), 8)
			return cmd
		}
		case 'trans_durations':
			return Buffer.concat([Buffer.from([1, 0, 0, 0, Number(options.trans), 0, 7, 0]), u32(options.frames)])
		case 'send_hex': {
			const hex = String(options.hex).replace(/\s+/g, '')
			if (!/^([0-9a-f]{2})+$/i.test(hex)) return undefined
			return Buffer.from(hex, 'hex')
		}
		case 'set_input_name': {
			const name = Buffer.from(String(options.name ?? ''), 'utf16le')
			// The size is a number of UTF-16 characters, not bytes
			return Buffer.concat([u32(10), u32(options.input), u32(name.length / 2), name])
		}
		case 'set_wipe': {
			if (legacy) return find(model.wipe, options.wipe)?.cmd
			const cmd = Buffer.from([1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0])
			cmd.writeUInt16LE(Number(options.wipe), 8)
			return cmd
		}
		case 'set_bus_matte':
			return busMatteCommand(model.id, options.rgb)
		case 'set_standard':
			return find(model.standard, options.standard)?.cmd
		default:
			// streamer, logo, audio_level, audio_src, menu, crosspoint, timer, func
			return find(model[actionId], options[actionId])?.cmd
	}
}
