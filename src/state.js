// Mixer state, updated from the decoded controls
import convert from 'color-convert'

export const createState = () => ({ input_names: {}, matte_hsv: [0, 0, 0], matte_rgb: [0, 0, 0] })

const KEY_REFRESH = new Set([
	'STATUS_TALLY_DSK1_FILL_SRC',
	'STATUS_TALLY_DSK2_FILL_SRC',
	'STATUS_TALLY_DSK1_KEY_SRC',
	'STATUS_TALLY_DSK2_KEY_SRC',
	'STATUS_TALLY_KEY1_FILL_SRC',
	'STATUS_TALLY_KEY2_FILL_SRC',
	'STATUS_TALLY_KEY3_FILL_SRC',
	'STATUS_TALLY_KEY4_FILL_SRC',
])

const SOURCES = {
	SWITCHER_PGM_SRC: 'pgm',
	SWITCHER_PST_SRC: 'pvw',
	SWITCHER_KEY1_KEY_SRC: 'key1',
	SWITCHER_KEY3_KEY_SRC: 'key3',
	SWITCHER_KEY4_KEY_SRC: 'key4',
	SWITCHER_DSK1_KEY_SRC: 'dsk1',
	SWITCHER_DSK2_KEY_SRC: 'dsk2',
	OUTPUT_AUX_CTRL_AUX1_SRC: 'aux1',
	OUTPUT_AUX_CTRL_AUX2_SRC: 'aux2',
	OUTPUT_AUX_CTRL_AUX3_SRC: 'aux3',
	OUTPUT_AUX_CTRL_AUX4_SRC: 'aux4',
	OUTPUT_HDMI1_OUT_SELECT: 'hdmi1',
	OUTPUT_DVI_OUT_SELECT: 'hdmi1',
	OUTPUT_HDMI2_OUT_SELECT: 'hdmi2',
	OUTPUT_HDMI3_OUT_SELECT: 'hdmi3',
	OUTPUT_SDI_OUT1_SELECT: 'sdi1',
	OUTPUT_MULTI_OUT1_SELECT: 'sdi1',
	OUTPUT_SDI_OUT2_SELECT: 'sdi2',
	OUTPUT_MULTI_OUT2_SELECT: 'sdi2',
}

/** control -> [state key, variable id, feedbacks] */
const SIMPLE = {
	SWITCHER_TRANS_NORMAL_REV: ['normrev_state', 'normrev_state', ['trans_state']],
	SWITCHER_TRANS_REVERSE: ['rev_state', 'rev_state', ['trans_state']],
	SWITCHER_TRANS_PREVIEW: ['preview_state', 'preview_state', ['trans_state']],
	SWITCHER_TRANS_BGND: ['bgnd_state', 'bgnd_state', ['trans_state']],
	SWITCHER_TRANS_PRIORITY: ['keypriority_state', 'keypriority_state', ['trans_state']],
	SWITCHER_FTB_ENABLE: ['ftbenable_state', 'ftbenable_state', ['ftb_state']],
	SWITCHER_FTB_LEVEL: ['ftb_level', 'ftb_level', ['ftb_state']],
	SWITCHER_FTB_DIRN: ['ftb_dirn_state', null, ['ftb_state']],
	SWITCHER_TRANS_TYPE: ['trans_current', null, ['trans_current']],
	ME_TRANS_DURATION: ['me_dur', 'me_dur', []],
	DSK_TRANS_DURATION: ['dsk_dur', 'dsk_dur', []],
	FTB_TRANS_DURATION: ['ftb_dur', 'ftb_dur', []],
	FTB_TRANS_STATE: ['ftb_trans_state', null, []],
	SWITCHER_WIPE_PATTERN_NUM: ['curr_wipe', 'curr_wipe', ['wipe_state']],
	AUDIO_MODE: ['audio_mode', 'audio_mode', ['audio_state']],
	...Object.fromEntries(
		['SDI1', 'SDI2', 'SDI3', 'SDI4', 'SDI5', 'SDI6', 'HDMI1', 'HDMI2', 'HDMI3'].map((name) => {
			const key = `audio_${name.toLowerCase()}`
			return [`AUDIO_${name}_ENABLE`, [key, key, ['audio_state']]]
		}),
	),
}

/**
 * Apply one control update.
 * Returns what has to be refreshed: { variables, feedbacks, refreshKeys, refreshNames }
 */
export function applyUpdate(state, model, { control, value, valueLabel }) {
	const result = { variables: {}, feedbacks: [], refreshKeys: false, refreshNames: false }
	const set = (key, newValue, variable = key) => {
		state[key] = newValue
		if (variable) result.variables[variable] = newValue
	}
	const source = (bus) => {
		state[`${bus}_in_src`] = value
		result.feedbacks.push(`${bus}_in`)
		const element = model[bus]?.find((c) => c.id === String(value))
		if (!element) return
		result.variables[`${bus}_in`] = element.label
		const isInput = model.inputs.some((i) => i.id === element.id)
		result.variables[`${bus}_in_name`] = (isInput && state.input_names[element.id]) || element.label
	}
	// SE-650/700 use the second keyer as PIP
	const isPip = model.id === 'se650' || model.id === 'se700'
	const keyName = (name) => (name === 'key2' && isPip ? 'pip' : name)

	if (SOURCES[control]) {
		source(SOURCES[control])
		return result
	}
	if (control === 'SWITCHER_KEY2_KEY_SRC') {
		source(keyName('key2'))
		return result
	}
	if (SIMPLE[control]) {
		const [key, variable, feedbacks] = SIMPLE[control]
		set(key, value, variable)
		result.feedbacks.push(...feedbacks)
		return result
	}

	let match = /^SWITCHER_(DSK\d|KEY\d)_KEYER_ON$/.exec(control)
	if (match) {
		const name = keyName(match[1].toLowerCase())
		set(`${name}_pgm_state`, value)
		result.feedbacks.push(`${name}_in`, 'keyer_state')
		return result
	}
	match = /^(?:SWITCHER_(DSK\d)_TRANS_ENABLE|SWITCHER_TRANS_(KEY\d))$/.exec(control)
	if (match) {
		const name = keyName((match[1] ?? match[2]).toLowerCase())
		// The transition flag is inverted while the keyer is on PGM
		set(`${name}_pvw_state`, state[`${name}_pgm_state`] == 1 ? (value == 1 ? 0 : 1) : value)
		result.feedbacks.push('keyer_state')
		return result
	}

	switch (control) {
		case 'AUDIO_SOURCE': {
			state.audio_src = value
			result.feedbacks.push('audio_src')
			const element = model.audio_src?.find((c) => c.id === String(value))
			if (element) result.variables.audio_src = element.label
			break
		}
		case 'MEMORY_SELECT':
			set('curr_user', value)
			result.feedbacks.push('curr_user')
			result.refreshNames = true
			break
		case 'SWITCHER_WIPE_LEVEL':
			state.tbar_state = value
			result.feedbacks.push('tbar_state', 'pvw_in', 'keyer_state')
			break
		case 'SWITCHER_DSK_TRANS_LEVEL':
			state.dsk_tbar_state = value
			result.feedbacks.push('dsk_tbar_state', 'keyer_state')
			break
		case 'DSK_TRANS_STATE':
			state.dsk_trans_state = value
			result.refreshKeys = value == 0 // stopped
			break
		case 'ME_TRANS_STATE':
			state.me_trans_state = value
			result.refreshKeys = value == 0 // stopped
			break
		case 'DSK_TRANS_COMMAND':
		case 'ME_TRANS_COMMAND':
			result.refreshKeys = value == 8 // ready
			break
		case 'SYSTEM_STANDARD':
			set('sys_standard', value)
			set('sys_standard_label', valueLabel)
			result.feedbacks.push('system_standard')
			break
		case 'SWITCHER_BUS_MATTE_HUE':
		case 'SWITCHER_BUS_MATTE_SAT':
		case 'SWITCHER_BUS_MATTE_LUMA':
			state.matte_hsv[['HUE', 'SAT', 'LUMA'].indexOf(control.split('_').pop())] = value
			state.matte_rgb = convert.hsv.rgb(state.matte_hsv)
			result.feedbacks.push('matte_color')
			break
		default:
			result.refreshKeys = KEY_REFRESH.has(control)
	}
	return result
}
