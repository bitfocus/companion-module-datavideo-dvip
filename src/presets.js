import { parseKeyerLabel } from './commands.js'
import { BLACK, GREEN, getFeedbacks, WHITE } from './feedbacks.js'
import { BUSES } from './models.js'

export function getPresets(self) {
	const model = self.model
	const presets = {}
	const sections = new Map()

	// Presets must give every feedback option: start from the definition defaults
	const definitions = getFeedbacks(self)
	const defaults = (id) => Object.fromEntries(definitions[id].options.map((option) => [option.id, option.default]))

	const add = (section, id, name, { text = name, down, up, feedback }) => {
		presets[id] = {
			type: 'simple',
			name,
			style: { text, size: '18', color: WHITE, bgcolor: BLACK },
			steps: [{ down: [down], up: up ? [up] : [] }],
			feedbacks: feedback
				? [{ feedbackId: feedback.id, options: { ...defaults(feedback.id), ...feedback.options } }]
				: [],
		}
		if (!sections.has(section)) sections.set(section, [])
		sections.get(section).push(id)
	}
	const action = (actionId, options) => ({ actionId, options })

	for (const [bus, title] of Object.entries(BUSES)) {
		if (!model[bus] || model.legacy_dvip) continue
		for (const choice of model[bus]) {
			const isInput = model.inputs.some((i) => i.id === choice.id)
			add(`${title} bus`, `${bus}_${choice.id}`, `${title} ${choice.label}`, {
				text: isInput ? `$(${self.label}:in${choice.id}_name)` : choice.label,
				down: action(`switch_${bus}`, { [`switch${bus}`]: choice.id }),
				feedback: { id: `${bus}_in`, options: { [`${bus}_in`]: choice.id } },
			})
		}
	}

	if (model.legacy_dvip) {
		// The legacy protocol works like a control panel: one command on press, one on release
		for (const [bus, title] of [
			['pgm', 'PGM'],
			['pvw', 'PVW'],
		]) {
			for (const choice of model[bus]) {
				add(`${title} bus`, `${bus}_${choice.id}`, `${choice.label} ${title}`, {
					down: action(`switch_${bus}`, { [`switch${bus}`]: choice.id }),
				})
			}
		}
		const pair = (section, name, actionId, optionId, down, up) =>
			add(section, `${actionId}_${down}`, name, {
				down: action(actionId, { [optionId]: String(down) }),
				up: up === undefined ? undefined : action(actionId, { [optionId]: String(up) }),
			})

		pair('Transition', 'Auto', 'trans', 'trans', 0, 1)
		pair('Transition', 'Cut', 'trans', 'trans', 2, 3)
		pair('Transition', 'Mix', 'trans', 'trans', 4)
		pair('Transition', 'Wipe', 'trans', 'trans', 5)
		pair('Transition', 'Freeze', 'trans', 'trans', 6, 7)
		for (const n of [1, 2, 3]) pair('Transition', `Speed ${n}`, 'trans', 'trans', 7 + n)
		;['DSK 1', 'PIP 1', 'PIP 2'].forEach((name, i) => {
			pair('Keyer', `${name} PGM`, 'keyer', 'keyer', i * 4, i * 4 + 1)
			pair('Keyer', `${name} PVW`, 'keyer', 'keyer', i * 4 + 2, i * 4 + 3)
		})
		const pairs = (section, actionId, names) =>
			names.forEach((name, i) => pair(section, name, actionId, actionId, i * 2, i * 2 + 1))
		pairs('Menu', 'menu', ['Up', 'Down', 'Left', 'Right', 'Enter', 'Menu'])
		pairs('Crosspoint', 'crosspoint', ['FS', 'Aux', 'Video', 'Audio'])
		pair('FTB', 'FTB', 'ftb', 'ftb', 2)
		pairs('Audio source', 'audio_src', ['Fixed', 'Follow'])
		pairs('Logo', 'logo', ['Logo 1', 'Logo 2', 'Clock'])
		pairs('Timer', 'timer', ['Timer'])
		pair('HDMI', 'MS / PGM', 'switch_hdmi1', 'switchhdmi1', 1, 2)
		pairs('Function', 'func', ['F1', 'F2', 'F3', 'F4'])
	} else {
		const transition = (name, id, feedback) =>
			add('Transition', `trans_${id}`, name, { down: action('trans', { trans: id }), feedback })
		for (const [name, id, current] of [
			['Mix', '4', '0'],
			['Wipe', '5', '1'],
			['Clip', '6', '2'],
			['DVE', '15', '3'],
		]) {
			if (model.trans.some((t) => t.id === id)) {
				transition(name, id, { id: 'trans_current', options: { trans: current } })
			}
		}
		transition('Auto', '0', { id: 'tbar_state', options: {} })
		transition('Cut', '1')
		if (model.trans.some((t) => t.id === '2')) transition('DSK Auto', '2', { id: 'dsk_tbar_state', options: {} })
		if (model.trans.some((t) => t.id === '3')) transition('DSK Cut', '3')

		for (const button of model.trans_btn) {
			add('Transition', `trans_btn_${button.id}`, button.label, {
				down: action('trans_btn', { trans: button.id }),
				feedback: { id: 'trans_state', options: { trans: button.id } },
			})
		}
		for (const keyer of model.keyer) {
			const pvw = parseKeyerLabel(keyer.label)?.bus === 'PVW'
			add('Keyer', `keyer_${keyer.id}`, keyer.label, {
				down: action('keyer', { keyer: keyer.id }),
				feedback: { id: 'keyer_state', options: { keyer: keyer.id, ...(pvw ? { bg: GREEN } : {}) } },
			})
		}
		for (const button of model.ftb) {
			add('FTB', `ftb_${button.id}`, button.label, {
				down: action('ftb', { ftb: button.id }),
				feedback: { id: 'ftb_state', options: { ftb: button.id } },
			})
		}
		for (const source of model.audio_src ?? []) {
			add('Audio source', `audio_src_${source.id}`, source.label, {
				down: action('audio_src', { audio_src: source.id }),
				feedback: { id: 'audio_src', options: { audio_src: source.id } },
			})
		}
		for (const output of model.audio ?? []) {
			add('Audio', `audio_${output.id}`, output.label, {
				down: action('audio', { audio: output.id }),
				feedback: { id: 'audio_state', options: { audio: output.id } },
			})
		}
		add('User load', 'user_1', 'User 1', {
			down: action('loaduser', { userid: 1 }),
			feedback: { id: 'curr_user', options: { userid: 1 } },
		})
		add('Wipe', 'wipe_1', 'Wipe 1', {
			down: action('set_wipe', { wipe: 1 }),
			feedback: { id: 'wipe_state', options: { wipe: 1 } },
		})
	}

	const structure = [...sections].map(([name, definitions]) => ({
		id: name.toLowerCase().replaceAll(' ', '-'),
		name,
		definitions,
	}))
	return { structure, presets }
}
