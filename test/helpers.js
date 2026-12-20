import Instance from '../src/main.js'

/** Instance wired to a fake Companion host which records what the module sends */
export function createInstance() {
	const host = { variables: {}, feedbacks: [], statuses: [], logs: [] }
	const context = {
		id: 'test',
		label: 'dvip',
		_isInstanceContext: true,
		setActionDefinitions: (d) => (host.actions = d),
		setFeedbackDefinitions: (d) => (host.feedbackDefinitions = d),
		setVariableDefinitions: (d) => (host.variableDefinitions = d),
		setPresetDefinitions: (structure, presets) => Object.assign(host, { structure, presets }),
		setVariableValues: (v) => Object.assign(host.variables, v),
		checkFeedbacks: (ids) => host.feedbacks.push(ids),
		updateStatus: (status) => host.statuses.push(status),
		saveConfig: () => {},
	}
	global.SENTRY_DSN = undefined
	return { instance: new Instance(context), host }
}
