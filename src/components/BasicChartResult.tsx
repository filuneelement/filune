import { useMemo } from 'react'
import { getCurrentJstYear } from '../lib/calculateMonthlyLuck'
import { calculateCanonicalChart } from '../lib/canonical/calculateCanonicalChart'
import type { BirthInput } from '../lib/canonical/types'
import type { FourPillars, ThreePillars } from '../lib/calculateEightChar'
import { CURRENT_CALCULATION_VERSION } from '../lib/canonical/version'
import type { FreeReading } from '../lib/product/reading'
import type { Messages, Locale } from '../i18n'
import ResultChapter from './result/ResultChapter'
import ResultChartDisclosure from './result/ResultChartDisclosure'
import ResultHero from './result/ResultHero'

type BasicChartResultProps = {
  birth: BirthInput
  pillars: FourPillars | ThreePillars
  reading?: FreeReading
  profileSummary: string
  birthDateTime: string
  timeCorrectionSummary?: string
  showSolarTermAmbiguity: boolean
  onBack: () => void
  messages: Messages
  locale: Locale
  name: string
}

export default function BasicChartResult({
  birth,
  pillars,
  reading,
  profileSummary,
  birthDateTime,
  timeCorrectionSummary,
  showSolarTermAmbiguity,
  onBack,
  messages: t,
  locale,
  name,
}: BasicChartResultProps) {
  const calculation = useMemo(() => {
    const now = new Date()
    return calculateCanonicalChart(birth, {
      referenceTime: now.toISOString(),
      calculationVersion: CURRENT_CALCULATION_VERSION,
      monthlyLuckYear: getCurrentJstYear(now),
    })
  }, [birth])
  return (
    <section className="result-screen" aria-label={t.resultTitle}>
      <ResultHero name={name} messages={t} />
      <header className="result-screen__header result-screen__header--meta">
        <div className="birth-step-top">
          <button className="story-back" type="button" aria-label={t.flow.back} onClick={onBack}>‹</button>
        </div>
        <p className="result-screen__profile">{profileSummary}</p>
        <p className="result-screen__birth-data">{birthDateTime}</p>
        {timeCorrectionSummary && <p className="result-screen__time-correction">{timeCorrectionSummary}</p>}
      </header>

      <div className="result-content">
        {reading && <div className="result-chapters" lang={reading.locale}>
          {reading.greeting && <h2>{reading.greeting}</h2>}
          {reading.intro?.map((text, index) => <p key={index}>{text}</p>)}
          {reading.chapters.map((chapter, index) => <ResultChapter key={chapter.id} number={index + 1}
            title={chapter.subtitle} paragraphs={chapter.paragraphs.map(text => ({ text }))} />)}
        </div>}
        <ResultChartDisclosure pillars={pillars} calculation={calculation} messages={t}
          locale={locale} showSolarTermAmbiguity={showSolarTermAmbiguity} />
      </div>
    </section>
  )
}
