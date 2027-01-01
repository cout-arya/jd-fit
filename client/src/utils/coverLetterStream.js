/**
 * Yield the text fragments of a cover letter from the server's event stream.
 * Throws if the server reports an error or the stream is cut off.
 * @param {ReadableStream<Uint8Array>} stream
 */
export async function* readCoverLetterStream(stream) {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) throw new Error('The connection closed before the letter was complete');

        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop(); // possibly incomplete
        for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            if (line === 'data: [DONE]') return;
            const { content, error } = JSON.parse(line.slice(6));
            if (error) throw new Error(error);
            yield content;
        }
    }
}
