// Decoding of the packets sent by the mixer

const COMMAND_ID_FILTER = 1265200 // 0x30 0x4e 0x13 0x00, seen on port 5001, behaves like GET_CONTROL
const SWITCHER_SUB_SECTIONS = [2, 200, 201, 202, 203] // main, PIP, flex source, reserved, logo
const MAX_PACKET = 1024 * 1024

/** TCP is a stream: rebuild packets from their 4 byte size prefix */
export class PacketReader {
	#pending = Buffer.alloc(0)

	push(chunk) {
		this.#pending = Buffer.concat([this.#pending, chunk])
		const packets = []
		while (this.#pending.length >= 4) {
			const size = this.#pending.readUInt32LE(0)
			if (size < 8 || size > MAX_PACKET) {
				// Not a size prefix: hand the data over untouched and resynchronise
				packets.push(this.#pending)
				this.#pending = Buffer.alloc(0)
				break
			}
			if (this.#pending.length < size) break
			packets.push(this.#pending.subarray(0, size))
			this.#pending = this.#pending.subarray(size)
		}
		return packets
	}

	reset() {
		this.#pending = Buffer.alloc(0)
	}
}

/** Returns the list of { control, value, valueLabel } found in a packet */
export function decodePacket(buffer, sections) {
	const updates = []
	if (buffer.length < 8) return updates

	let commandId = buffer.readInt32LE(4)
	if (commandId === COMMAND_ID_FILTER) commandId = 0
	// Only GET_CONTROL (0) and SET_CONTROL (1) carry control values
	if (commandId !== 0 && commandId !== 1) return updates

	for (let i = 8; i + 8 <= buffer.length; i += 8) {
		let controlId = buffer.readInt16LE(i)
		let sectionId = buffer.readInt16LE(i + 2)

		if (sectionId === 3) {
			// Input section: the first byte is split in input/control nibbles
			controlId = buffer.readUInt8(i) & 0xf
		} else if (sectionId === 2) {
			// Switcher section has sub sections (SE-3200 ethernet spec 4.1.4)
			controlId = buffer.readUInt8(i)
			sectionId = SWITCHER_SUB_SECTIONS[buffer.readUInt8(i + 1)] ?? sectionId
		}

		const control = sections.find((s) => s.id === sectionId)?.controls.find((c) => c.id === controlId)
		if (!control) continue

		let value
		if (control.type === 'float') value = buffer.readFloatLE(i + 4)
		else if (control.type === 'int') value = buffer.readInt32LE(i + 4)
		else if (control.type === 'flag') value = buffer.readUInt8(i + 4)

		const valueLabel = control.values?.find((v) => v.id == value)?.label ?? null
		updates.push({ control: control.label, value, valueLabel })
	}
	return updates
}
