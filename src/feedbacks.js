import { combineRgb } from '@companion-module/base'
import { parseKeyerLabel } from './commands.js'
import { BUSES, defaultChoice, toChoices } from './models.js'

export const WHITE = combineRgb(255, 255, 255)
export const BLACK = combineRgb(0, 0, 0)
export const RED = combineRgb(255, 0, 0)
export const GREEN = combineRgb(51, 102, 0)
export const ORANGE = combineRgb(255, 56, 0)

const TRANS_STATES = {
	'NORM REV': 'normrev_state',
	REV: 'rev_state',
	'TRANS PVW': 'preview_state',
	'KEY PRIORITY': 'keypriority_state',
	BACKGROUND: 'bgnd_state',
}

export function getFeedbacks(self) {
	const model = self.model
	const feedbacks = {}
	// No feedback with the legacy protocol (SE-2200)
	if (model.legacy_dvip) return feedbacks

	const color = (id, label, value) => ({ type: 'colorpicker', id, label, default: value })
	const colors = (bg, suffix = '', text = '') => [
		color(`fg${suffix}`, `Foreground color${text}`, WHITE),
		color(`bg${suffix}`, `Background color${text}`, bg),
	]
	const dropdown = (id, label, list, wanted) => ({
		type: 'dropdown',
		id,
		label,
		choices: toChoices(list),
		default: defaultChoice(list, wanted),
	})
	const style = (options, suffix = '') => ({ color: options[`fg${suffix}`], bgcolor: options[`bg${suffix}`] })
	const add = (id, name, options, callback) => {
		feedbacks[id] = { type: 'advanced', name, options, callback: (feedback) => callback(feedback.options) ?? {} }
	}
	const find = (list, id) => list.find((element) => element.id === String(id))

	for (const [bus, title] of Object.entries(BUSES)) {
		if (!model[bus]) continue
		const id = `${bus}_in`
		const isOutput = bus.startsWith('hdmi') || bus.startsWith('sdi')
		const input = dropdown(id, 'Input', model[bus], isOutput ? '1' : '0')
		const matches = (options) => self.state[`${bus}_in_src`] == options[id]

		if (bus === 'pgm') {
			add(id, 'Color for PGM', [...colors(RED), input], (o) => (matches(o) ? style(o) : undefined))
		} else if (bus === 'pvw') {
			add(id, 'Color for PVW', [...colors(GREEN), ...colors(ORANGE, '_trans', ' during transition'), input], (o) =>
				matches(o) ? style(o, self.state.tbar_state > 0 ? '_trans' : '') : undefined,
			)
		} else if (/^(key|dsk|pip)/.test(bus)) {
			add(id, `Color for ${title} Aux`, [...colors(GREEN), input, ...colors(RED, '_pgm', ' when on PGM')], (o) =>
				matches(o) ? style(o, self.state[`${bus}_pgm_state`] == 1 ? '_pgm' : '') : undefined,
			)
		} else {
			add(id, `Color for ${title} ${isOutput ? 'Output' : 'Bus'}`, [...colors(GREEN), input], (o) =>
				matches(o) ? style(o) : undefined,
			)
		}
	}

	add(
		'keyer_state',
		'Color for Keyer states',
		[...colors(RED), ...colors(ORANGE, '_trans', ' during transition'), dropdown('keyer', 'Keyer', model.keyer)],
		(o) => {
			const element = find(model.keyer, o.keyer)
			const keyer = element && parseKeyerLabel(element.label)
			if (!keyer) return
			const bus = keyer.bus.toLowerCase()
			if (!(self.state[`${keyer.name}_${bus}_state`] > 0)) return
			let running = false
			if (bus === 'pvw') {
				if (keyer.name.startsWith('dsk')) running = self.state.dsk_tbar_state > 0
				else if (['key1', 'key2', 'pip'].includes(keyer.name)) running = self.state.tbar_state > 0
			}
			return style(o, running ? '_trans' : '')
		},
	)

	add(
		'trans_state',
		'Color for Transition button states',
		[...colors(GREEN), dropdown('trans', 'Button', model.trans_btn, '7')],
		(o) => {
			const element = find(model.trans_btn, o.trans)
			if (element && self.state[TRANS_STATES[element.label]] > 0) return style(o)
		},
	)

	add(
		'ftb_state',
		'Color for FTB button states',
		[...colors(GREEN), ...colors(ORANGE, '_run', ' while FTB runs'), dropdown('ftb', 'Button', model.ftb)],
		(o) => {
			const element = find(model.ftb, o.ftb)
			const { ftbenable_state: enabled, ftb_level: level, ftb_dirn_state: direction } = self.state
			if (element?.label === 'FTB ENABLE' && enabled > 0) return style(o)
			if (element?.label !== 'FTB' || enabled == 0) return
			if (level > 0 && enabled == 1) return style(o, '_run')
			if (direction == 1 && enabled == 1) return style(o)
		},
	)

	add(
		'trans_current',
		'Color for current transition',
		[
			...colors(GREEN),
			dropdown('trans', 'Transition', [
				{ id: '0', label: 'Mix' },
				{ id: '1', label: 'Wipe' },
				{ id: '2', label: 'Clip' },
				{ id: '3', label: 'DVE Trans' },
			]),
		],
		(o) => (self.state.trans_current == o.trans ? style(o) : undefined),
	)

	add('tbar_state', 'Color for T Bar transition', colors(ORANGE), (o) =>
		self.state.tbar_state > 0 ? style(o) : undefined,
	)
	add('dsk_tbar_state', 'Color for T Bar DSK transition', colors(ORANGE), (o) =>
		self.state.dsk_tbar_state > 0 ? style(o) : undefined,
	)

	if (model.audio) {
		add(
			'audio_state',
			'Color for current Audio states',
			[...colors(GREEN), dropdown('audio', 'Select', model.audio, '8')],
			(o) => {
				const label = find(model.audio, o.audio)?.label
				if (!label) return
				// 'SDI 1 Audio' -> audio_sdi1
				const key =
					label === 'External Audio' ? 'audio_mode' : `audio_${label.split(' ').slice(0, 2).join('').toLowerCase()}`
				if (self.state[key] > 0) return style(o)
			},
		)
	}

	if (model.audio_src) {
		add(
			'audio_src',
			'Color for current Audio Source',
			[...colors(GREEN), dropdown('audio_src', 'Source', model.audio_src)],
			(o) => (self.state.audio_src != null && self.state.audio_src == o.audio_src ? style(o) : undefined),
		)
	}

	add(
		'curr_user',
		'Color for currently loaded user',
		[...colors(GREEN), { type: 'number', id: 'userid', label: 'User 1-999', default: 1, min: 1, max: 999 }],
		(o) => (self.state.curr_user == o.userid ? style(o) : undefined),
	)
	add(
		'wipe_state',
		'Color for currently selected wipe',
		[...colors(GREEN), { type: 'number', id: 'wipe', label: 'Wipe Number', default: 1, min: 1, max: 100 }],
		(o) => (self.state.curr_wipe == o.wipe ? style(o) : undefined),
	)
	add('matte_color', 'Color for Matte', [], () => ({ bgcolor: combineRgb(...self.state.matte_rgb) }))
	add(
		'system_standard',
		'Color for current System Standard',
		[...colors(GREEN), dropdown('standard', 'Format', model.standard)],
		(o) => (self.state.sys_standard != null && self.state.sys_standard == o.standard ? style(o) : undefined),
	)

	return feedbacks
}
