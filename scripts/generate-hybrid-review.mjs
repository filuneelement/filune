import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'vite'

const filename = process.argv[2]
if (!filename || !process.env.OPENAI_API_KEY || !process.env.FILUNE_READING_MODEL) {
  throw new Error('Provide a local PaidReadingInput JSON path, OPENAI_API_KEY and FILUNE_READING_MODEL')
}
const input = JSON.parse(await readFile(filename, 'utf8'))
const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } })
try {
  const [{ buildReadingEvidence }, { generateReading, promptVersion }, { openAIReadingProvider }] = await Promise.all([
    vite.ssrLoadModule('/src/lib/reading/hybrid/evidence.ts'),
    vite.ssrLoadModule('/src/lib/reading/hybrid/generate.ts'),
    vite.ssrLoadModule('/src/server/openAIReading.ts'),
  ])
  const provider = openAIReadingProvider(process.env)
  const evidence = buildReadingEvidence(input)
  const result = await generateReading(evidence, provider)
  await mkdir('artifacts/hybrid', { recursive: true })
  const directory = await mkdtemp('artifacts/hybrid/live-')
  const json = data => JSON.stringify(data, null, 2)
  await writeFile(join(directory, 'evidence.json'), json(evidence))
  await writeFile(join(directory, 'validation.json'), json({ promptVersion, provider: provider.name, model: provider.model, ...result }))
  if (result.status === 'validated') {
    const { greeting, chapters } = result.manuscript
    await writeFile(join(directory, 'manuscript.md'), [greeting, ...chapters.map(chapter =>
      [`## ${chapter.id}. ${chapter.subtitle}`, ...chapter.paragraphs.map(paragraph => paragraph.text)].join('\n\n'))].join('\n\n'))
  } else {
    process.exitCode = 1
  }
  console.log(directory, result.status)
} finally {
  await vite.close()
}
