import { BUSES, defaultChoice, toChoices } from './models.js'

export function getActions(self) {
	const model = self.model
	const actions = {}
	const add = (id, name, options) => {
		actions[id] = { name, options, callback: (action) => self.runAction(id, action.options) }
	}
	const dropdown = (id, label, list, wanted) => ({
		type: 'dropdown',
		id,
		label,
		choices: toChoices(list),
		default: defaultChoice(list, wanted),
	})
	const number = (id, label, min, max, value) => ({ type: 'number', id, label, min, max, default: value })

	/** One action holding a list of choices, only for the models that have this list */
	const list = (id, name, optionId = id, label = 'Action', source = id, wanted) => {
		if (model[source]) add(id, name, [dropdown(optionId, label, model[source], wanted)])
	}

	for (const [bus, title] of Object.entries(BUSES)) {
		const isOutput = bus.startsWith('hdmi') || bus.startsWith('sdi')
		const name = bus === 'pgm' || bus === 'pvw' ? title : `${title} ${isOutput ? 'Output' : 'Aux'}`
		list(`switch_${bus}`, `Switch ${name}`, `switch${bus}`, 'Input', bus, isOutput ? '1' : '0')
	}

	list('trans', 'Transition Controls')
	list('trans_btn', 'Additional Transition Controls', 'trans', 'Action', 'trans_btn', '7')
	list('keyer', 'Keyer Controls')
	list('ftb', 'Fade to Black')
	list('logo', 'Logo Controls')
	list('audio', 'Audio Controls', 'audio', 'Select', 'audio', '8')
	list('audio_level', 'Audio Level Controls', 'audio_level', 'Select')
	list('audio_src', 'Select Audio Source', 'audio_src', 'Select')
	list('streamer', 'Streamer Options')
	list('menu', 'Menu Controls')
	list('crosspoint', 'Crosspoint Controls')
	list('timer', 'Timer Controls')
	list('func', 'Function Buttons')

	if (model.legacy_dvip) {
		list('wipe', 'Select Wipe', 'wipe', 'Wipe')
		actions.set_wipe = { ...actions.wipe, callback: (action) => self.runAction('set_wipe', action.options) }
		delete actions.wipe
	} else {
		add('set_wipe', 'Select Wipe', [number('wipe', 'Wipe Number', 1, 100, 1)])
		add('loaduser', 'Load User', [number('userid', 'User 1-999', 1, 999, 1)])
		add('saveuser', 'Save User', [number('userid', 'User 1-999', 1, 999, 1)])
		add('trans_durations', 'Transition Duration', [
			dropdown(
				'trans',
				'Select',
				[
					{ id: '3', label: 'ME Duration' },
					{ id: '8', label: 'DSK Duration' },
					{ id: '13', label: 'FTB Duration' },
				],
				'3',
			),
			number('frames', 'Frames', 0, 999, 10),
		])
		add('set_input_name', 'Set Input Name', [
			dropdown('input', 'Input', model.inputs, '1'),
			{ type: 'textinput', id: 'name', label: 'Name', default: '', useVariables: true },
		])
		add('set_bus_matte', 'Set Bus Matte Color', [
			{ type: 'colorpicker', id: 'rgb', label: 'RGB color', default: 0xff0000 },
		])
		list('set_standard', 'Set System Standard', 'standard', 'Format', 'standard')
	}

	add('send_hex', 'Send Hex Value', [{ type: 'textinput', id: 'hex', label: 'Hex Input', default: '' }])

	return actions
}
