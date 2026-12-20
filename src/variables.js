import { BUSES } from './models.js'

export function getVariables(model) {
	const variables = {}
	const add = (id, name) => (variables[id] = { name })

	add('command_port', 'Current Command TCP Port')
	add('realtime_port', 'Current Real Time TCP Port')
	if (model.legacy_dvip) return variables

	for (const [bus, title] of Object.entries(BUSES)) {
		if (!model[bus]) continue
		add(`${bus}_in`, `Current ${title} source`)
		add(`${bus}_in_name`, `Current ${title} source name`)
		if (/^(key|dsk|pip)/.test(bus)) {
			add(`${bus}_pgm_state`, `Current ${title} PGM state`)
			add(`${bus}_pvw_state`, `Current ${title} PVW state`)
		}
	}
	for (const input of model.inputs) add(`in${input.id}_name`, `Current In ${input.id} Name`)

	add('audio_src', 'Current Audio source')
	add('me_dur', 'Current ME Duration in Frames')
	add('dsk_dur', 'Current DSK Duration in Frames')
	add('ftb_dur', 'Current FTB Duration in Frames')
	add('curr_user', 'Current User Number')
	add('normrev_state', 'Current NORM REV state')
	add('rev_state', 'Current REV state')
	add('preview_state', 'Current TRANS PREVIEW state')
	add('bgnd_state', 'Current BACKGROUND state')
	add('keypriority_state', 'Current KEY PRIORITY state')
	add('ftbenable_state', 'Current FTB ENABLE state')
	add('ftb_level', 'Current FTB Level')
	add('curr_wipe', 'Currently selected wipe')
	add('audio_mode', 'Current audio mode')
	for (const n of [1, 2, 3, 4, 5, 6]) add(`audio_sdi${n}`, `Current audio SDI ${n} enable state`)
	for (const n of [1, 2, 3]) add(`audio_hdmi${n}`, `Current audio HDMI ${n} enable state`)
	add('sys_standard', 'Current System Standard ID')
	add('sys_standard_label', 'Current System Standard Format')

	return variables
}
