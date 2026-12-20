// A fake SE-3200 on localhost: port discovery, realtime feedback, commands and input names
import assert from 'node:assert/strict'
import net from 'node:net'
import { test } from 'node:test'
import { prependPacketSize } from '../src/commands.js'
import { createInstance } from './helpers.js'

const listen = (port, onSocket) =>
	new Promise((resolve) => {
		const sockets = new Set()
		const server = net.createServer((socket) => {
			sockets.add(socket)
			onSocket(socket)
		})
		server.listen(port, '127.0.0.1', () =>
			resolve({ close: () => (sockets.forEach((s) => s.destroy()), server.close()) }),
		)
	})
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('connects, reads names and state, sends commands', async () => {
	const received = []
	let realtime
	const discovery = await listen(5009, (socket) =>
		socket.once('data', () => socket.write(Buffer.from([8, 0, 0, 0, 0x89, 0x13, 0, 0]))),
	)
	const realtimeServer = await listen(5001, (socket) => (realtime = socket))
	const commandServer = await listen(5002, (socket) => {
		let pending = Buffer.alloc(0)
		socket.on('data', (data) => {
			pending = Buffer.concat([pending, data])
			while (pending.length >= 4 && pending.length >= pending.readUInt32LE(0)) {
				const packet = pending.subarray(0, pending.readUInt32LE(0))
				pending = pending.subarray(packet.length)
				if (packet.length === 12 && packet.readUInt32LE(4) === 9) {
					const name = Buffer.from(`Cam ${packet.readUInt32LE(8)}`, 'utf16le')
					const reply = Buffer.alloc(8)
					reply.writeUInt32LE(3, 0)
					reply.writeUInt32LE(name.length / 2, 4)
					socket.write(prependPacketSize(Buffer.concat([Buffer.from([9, 0, 0, 0]), reply, name])))
				} else received.push(packet.toString('hex'))
			}
		})
	})

	const { instance, host } = createInstance()
	await instance.init({ modelID: 'se3200', host: '127.0.0.1', port: '0' })
	await wait(300)
	assert.equal(host.variables.command_port, 5002)
	assert.equal(host.variables.in12_name, 'Cam 12')
	assert.equal(host.statuses.at(-1), 'ok')

	// PGM = In 3 (switcher section 2, control 0x94), split over two TCP chunks
	const state = prependPacketSize(Buffer.from([1, 0, 0, 0, 0x94, 0, 2, 0, 3, 0, 0, 0]))
	realtime.write(state.subarray(0, 5))
	await wait(50)
	realtime.write(state.subarray(5))
	await wait(100)
	assert.equal(host.variables.pgm_in, 'In 3')
	assert.equal(host.variables.pgm_in_name, 'Cam 3')

	received.length = 0
	instance.runAction('switch_pvw', { switchpvw: '4' })
	await wait(100)
	assert.ok(received.includes('100000000100000095000200' + '04000000'), received.join())

	await instance.destroy()
	for (const server of [discovery, realtimeServer, commandServer]) server.close()
})
