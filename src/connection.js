// Network side of DVIP
import { InstanceStatus, TCPHelper } from '@companion-module/base'
import { prependPacketSize } from './commands.js'
import { PacketReader } from './decoder.js'

const NULL_PACKET = Buffer.from([0x08, 0, 0, 0, 0, 0, 0, 0])
const NULL_PACKET_CMD = Buffer.from([0x08, 0, 0, 0, 0x01, 0, 0, 0])
const FILTER_PACKET = Buffer.from([0x08, 0, 0, 0, 0x30, 0x4e, 0x13, 0])
const PORT_REQUEST = Buffer.from([0x08, 0, 0, 0, 0x01, 0, 0xaa, 0x55])
const LEGACY_REQUEST_STATE = Buffer.from([0xe2, 0xe4, 0x0f, 0, 0xff, 0x01, 0x22, 0, 0, 0x9f, 0x0d])
const LEGACY_NULL_PACKET = Buffer.from([0xe2, 0xe4, 0x0f, 0, 0xff, 0x01, 0x23, 0, 0, 0xce, 0xcd])

const PORT_DISCOVERY = 5009
const PORT_LEGACY = 9000
const REALTIME_PORTS = [5001, 5003, 5005, 5007]
const RETRY_MS = 2000
const NAME_TIMEOUT_MS = 1000

export class DvipConnection {
	#sockets = []
	#command
	#retryTimer
	#nameTimer
	#pendingName = 0
	#closed = false

	/**
	 * @param {object} options host, port ('0' = auto), model, legacyFeedback
	 * @param {object} handlers status, log, ports, packet, inputName
	 */
	constructor(options, handlers) {
		this.options = options
		this.handlers = handlers
	}

	open() {
		this.#closed = false
		const port = Number(this.options.port ?? 0)
		this.handlers.status(InstanceStatus.Connecting)

		if (port !== 0) this.#connect(port + 1, port)
		else if (this.options.model.legacy_dvip) this.#connect(PORT_LEGACY, 0)
		else this.#requestPort()
	}

	close() {
		this.#closed = true
		clearTimeout(this.#retryTimer)
		this.#retryTimer = undefined
		this.#destroySockets()
	}

	/** Send a command built by buildCommand() */
	send(cmd) {
		if (!this.#command?.isConnected) return false
		if (this.options.model.legacy_dvip) {
			void this.#command.send(cmd)
			if (this.options.legacyFeedback) void this.#command.send(LEGACY_REQUEST_STATE)
		} else {
			void this.#command.send(prependPacketSize(cmd))
		}
		return true
	}

	/** Names are requested one by one: the reply does not tell which input it is for */
	requestInputNames() {
		if (this.options.model.legacy_dvip || this.#pendingName !== 0) return
		this.#requestName(1)
	}

	#requestName(input) {
		clearTimeout(this.#nameTimer)
		if (input > this.options.model.inputs.length || !this.#command?.isConnected) {
			this.#pendingName = 0
			return
		}
		this.#pendingName = input
		const packet = Buffer.from([0x0c, 0, 0, 0, 0x09, 0, 0, 0, 0, 0, 0, 0])
		packet.writeUInt32LE(input, 8)
		void this.#command.send(packet)
		this.#nameTimer = setTimeout(() => (this.#pendingName = 0), NAME_TIMEOUT_MS)
	}

	#destroySockets() {
		clearTimeout(this.#nameTimer)
		this.#pendingName = 0
		for (const socket of this.#sockets) socket.destroy()
		this.#sockets = []
		this.#command = undefined
	}

	#restart() {
		if (this.#closed || this.#retryTimer) return
		this.#retryTimer = setTimeout(() => {
			this.#retryTimer = undefined
			this.#destroySockets()
			this.open()
		}, RETRY_MS)
	}

	#socket(port, onError) {
		const socket = new TCPHelper(this.options.host, port)
		this.#sockets.push(socket)
		socket.on('error', (err) => {
			this.handlers.log('error', `Network error on port ${port}: ${err.message}`)
			this.handlers.status(InstanceStatus.ConnectionFailure, err.message)
			onError?.()
		})
		return socket
	}

	#requestPort() {
		const socket = this.#socket(PORT_DISCOVERY, () => this.#restart())
		socket.on('connect', () => void socket.send(PORT_REQUEST))
		socket.on('data', (buffer) => {
			const port = buffer.length === 8 ? buffer.readInt16LE(4) : 0
			if (!REALTIME_PORTS.includes(port)) {
				this.handlers.log('warn', 'No free control port on the mixer, retrying')
				this.#restart()
				return
			}
			this.#destroySockets()
			this.#connect(port + 1, port)
		})
	}

	#connect(commandPort, realtimePort) {
		const legacy = this.options.model.legacy_dvip
		const auto = Number(this.options.port ?? 0) === 0
		// With an automatic port, go back to the discovery after an error
		const onError = !legacy && auto ? () => this.#restart() : undefined
		this.handlers.ports(commandPort, realtimePort)

		if (!legacy) {
			const realtime = this.#socket(realtimePort, onError)
			const reader = new PacketReader()
			realtime.on('connect', () => {
				reader.reset()
				void realtime.send(NULL_PACKET)
			})
			realtime.on('data', (chunk) => {
				for (const packet of reader.push(chunk)) {
					void realtime.send(NULL_PACKET)
					if (![NULL_PACKET, NULL_PACKET_CMD, FILTER_PACKET].some((p) => p.equals(packet))) {
						this.handlers.packet(packet)
					}
				}
			})
		}

		const command = this.#socket(commandPort, onError)
		const reader = new PacketReader()
		this.#command = command
		command.on('status_change', (status, message) => this.handlers.status(status, message))
		command.on('connect', () => {
			reader.reset()
			if (legacy) {
				void command.send(LEGACY_NULL_PACKET)
			} else {
				void command.send(NULL_PACKET)
				this.requestInputNames()
			}
		})
		command.on('data', (chunk) => {
			if (legacy) {
				// No feedback for the legacy protocol, only keep the link alive
				void command.send(LEGACY_NULL_PACKET)
				return
			}
			for (const packet of reader.push(chunk)) this.#onCommandPacket(packet)
		})
	}

	#onCommandPacket(packet) {
		if (packet.equals(NULL_PACKET_CMD) || packet.equals(NULL_PACKET)) {
			void this.#command.send(packet)
			return
		}
		if (this.#pendingName !== 0) {
			const position = packet.indexOf('03000000', 0, 'hex')
			if (position > -1 && position + 8 <= packet.length) {
				const bytes = packet.readUInt16LE(position + 4) * 2 // UTF-16
				const input = this.#pendingName
				this.handlers.inputName(input, packet.subarray(position + 8, position + 8 + bytes).toString('utf16le'))
				this.#requestName(input + 1)
				return
			}
		}
		this.handlers.packet(packet)
	}
}
