import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildCommand } from '../src/commands.js'
import { MODELS } from '../src/models.js'
import { createInstance } from './helpers.js'

const checkOptions = (definition, options, where) => {
	for (const [id, value] of Object.entries(options)) {
		const option = definition.options.find((o) => o.id === id)
		assert.ok(option, `${where}: unknown option ${id}`)
		if (option.type === 'dropdown') {
			assert.ok(
				option.choices.some((c) => c.id === value),
				`${where}: ${id}=${value} not in choices`,
			)
		}
		if (option.type === 'number') assert.ok(value >= option.min && value <= option.max, `${where}: ${id}`)
	}
}

for (const model of Object.values(MODELS)) {
	test(`${model.label}: actions, feedbacks and presets are consistent`, async () => {
		const { instance, host } = createInstance()
		await instance.init({ modelID: model.id, host: '' })

		for (const [id, action] of Object.entries(host.actions)) {
			const options = Object.fromEntries(action.options.map((o) => [o.id, o.default]))
			checkOptions(action, options, `action ${id}`)
			assert.ok(
				action.options.every((o) => o.default !== undefined),
				id,
			)
			// Building a command with the default values must never throw
			buildCommand(model, id, options, instance.state)
			// Every choice of a list must produce a command (FTB depends on the mixer state)
			for (const option of action.options.filter((o) => o.type === 'dropdown' && id !== 'ftb')) {
				for (const choice of option.choices) {
					const cmd = buildCommand(model, id, { ...options, [option.id]: choice.id }, instance.state)
					assert.ok(Buffer.isBuffer(cmd), `${id} ${choice.label}`)
				}
			}
		}
		for (const [id, feedback] of Object.entries(host.feedbackDefinitions)) {
			const options = Object.fromEntries(feedback.options.map((o) => [o.id, o.default]))
			checkOptions(feedback, options, `feedback ${id}`)
			assert.equal(typeof feedback.callback({ options }), 'object', id)
		}
		const listed = host.structure.flatMap((section) => section.definitions)
		assert.deepEqual(listed.sort(), Object.keys(host.presets).sort())
		for (const [id, preset] of Object.entries(host.presets)) {
			for (const step of preset.steps) {
				for (const action of [...step.down, ...step.up]) {
					assert.ok(host.actions[action.actionId], `${id}: ${action.actionId}`)
					checkOptions(host.actions[action.actionId], action.options, id)
				}
			}
			for (const feedback of preset.feedbacks) {
				assert.ok(host.feedbackDefinitions[feedback.feedbackId], `${id}: ${feedback.feedbackId}`)
				checkOptions(host.feedbackDefinitions[feedback.feedbackId], feedback.options, id)
			}
		}
		await instance.destroy()
	})
}
