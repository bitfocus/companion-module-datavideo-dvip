import { InstanceBase, InstanceStatus, Regex } from '@companion-module/base'
import { getActions } from './actions.js'
import { buildCommand, getControlSections } from './commands.js'
import { DvipConnection } from './connection.js'
import { decodePacket } from './decoder.js'
import { getFeedbacks } from './feedbacks.js'
import { getModel, MODELS, PORT_CHOICES } from './models.js'
import { getPresets } from './presets.js'
import { applyUpdate, createState } from './state.js'
import { UpgradeScripts } from './upgrades.js'
import { getVariables } from './variables.js'

export { UpgradeScripts }

export default class DatavideoDvipInstance extends InstanceBase {
	state = createState()
	#keyTimer

	async init(config) {
		this.#start(config)
	}

	async configUpdated(config) {
		this.#start(config)
	}

	async destroy() {
		this.#stop()
	}

	getConfigFields() {
		return [
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'Information',
				value: 'This module controls a Datavideo vision mixer. Use Auto port selection for SE-2200.',
			},
			{ type: 'textinput', id: 'host', label: 'IP Address', width: 6, default: '192.168.1.101', regex: Regex.IP },
			{ type: 'dropdown', id: 'port', label: 'Port', width: 6, choices: PORT_CHOICES, default: '0' },
			{
				type: 'dropdown',
				id: 'modelID',
				label: 'Model',
				width: 6,
				choices: Object.values(MODELS).map(({ id, label }) => ({ id, label })),
				default: 'se1200mu',
			},
			{ type: 'checkbox', id: 'debug', label: 'Log all packets (debug)', width: 6, default: false },
			{
				type: 'checkbox',
				id: 'legacy_feedback',
				label: 'SE-2200 feedback request (testing)',
				width: 6,
				default: false,
			},
		]
	}

	/** Called by the actions */
	runAction(actionId, options) {
		const cmd = buildCommand(this.model, actionId, options, this.state)
		if (!cmd) return
		if (!this.connection?.send(cmd)) {
			this.log('warn', `Not connected, "${actionId}" was not sent`)
			return
		}
		this.#debug(`Sent ${actionId}: ${cmd.toString('hex')}`)
		if (this.model.legacy_dvip) return
		if (actionId === 'set_input_name') this.connection.requestInputNames()
		if (actionId === 'trans') this.#refreshKeys(100)
	}

	#start(config) {
		this.#stop()
		this.config = config
		this.model = getModel(config.modelID)
		this.state = createState()
		this.sections = getControlSections(this.model.id)

		this.setActionDefinitions(getActions(this))
		this.setFeedbackDefinitions(getFeedbacks(this))
		this.setVariableDefinitions(getVariables(this.model))
		const { structure, presets } = getPresets(this)
		this.setPresetDefinitions(structure, presets)

		if (!config.host) {
			this.updateStatus(InstanceStatus.BadConfig, 'No IP address')
			return
		}

		this.connection = new DvipConnection(
			{ host: config.host, port: config.port, model: this.model, legacyFeedback: config.legacy_feedback === true },
			{
				status: (status, message) => this.updateStatus(status, message),
				log: (level, message) => this.log(level, message),
				ports: (command, realtime) => this.setVariableValues({ command_port: command, realtime_port: realtime }),
				packet: (packet) => this.#onPacket(packet),
				inputName: (input, name) => {
					this.state.input_names[input] = name
					this.setVariableValues({ [`in${input}_name`]: name })
				},
			},
		)
		this.connection.open()
	}

	#stop() {
		clearTimeout(this.#keyTimer)
		this.#keyTimer = undefined
		this.connection?.close()
		this.connection = undefined
	}

	#onPacket(packet) {
		this.#debug(`Received: ${packet.toString('hex')}`)
		const variables = {}
		const feedbacks = new Set()

		for (const update of decodePacket(packet, this.sections)) {
			this.#debug(`${update.control} = ${update.value}`)
			const result = applyUpdate(this.state, this.model, update)
			Object.assign(variables, result.variables)
			for (const id of result.feedbacks) feedbacks.add(id)
			if (result.refreshKeys) this.#refreshKeys(10)
			if (result.refreshNames) this.connection?.requestInputNames()
		}

		if (Object.keys(variables).length) this.setVariableValues(variables)
		if (feedbacks.size) this.checkFeedbacks(...feedbacks)
	}

	/** Ask the mixer for all key and DSK states, grouping close requests */
	#refreshKeys(delay) {
		if (this.#keyTimer) return
		this.#keyTimer = setTimeout(() => {
			this.#keyTimer = undefined
			const controls = this.model.keyer.map((keyer) => keyer.cmd.subarray(4, 8))
			// send() adds the packet size, command id 0 is GET_CONTROL
			this.connection?.send(Buffer.concat([Buffer.alloc(4), ...controls]))
		}, delay)
	}

	#debug(message) {
		if (this.config.debug === true) this.log('debug', message)
	}
}
