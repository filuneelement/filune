import { useEffect, useMemo, useState } from 'react'
import { getCurrentJstYear } from '../lib/calculateMonthlyLuck'
import { calculateCanonicalChart } from '../lib/canonical/calculateCanonicalChart'
import type { BirthInput } from '../lib/canonical/types'
import type { FourPillars, ThreePillars } from '../lib/calculateEightChar'
import { CURRENT_CALCULATION_VERSION } from '../lib/canonical/version'
import { singleReadingPrice } from '../lib/product/singleReadingOffer'
import { readPurchasedResult, type PublishedReading } from '../lib/product/purchasedReading'
import { personalTopics, type Messages, type Locale } from '../i18n'
import PremiumResultPreview from './result/PremiumResultPreview'
import ResultChapter from './result/ResultChapter'
import ResultChartDisclosure from './result/ResultChartDisclosure'
import ResultHero from './result/ResultHero'

type BasicChartResultProps = {
  birth: BirthInput
  pillars: FourPillars | ThreePillars
  interestTopic?: string
  selectedStatus?: string
  relationshipStatus?: string
  careerStatus?: string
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
  interestTopic,
  selectedStatus,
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
  const [reading, setReading] = useState<PublishedReading>()
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('purchaseId')
    if (!id) return
    let active = true
    void readPurchasedResult(id, 'single-premium').then(result => result ?? readPurchasedResult(id, 'single-premium', true)).then(result => {
      if (active) setReading(result)
    }).catch(() => { if (active) setReading(undefined) })
    return () => { active = false }
  }, [])
  const selectedTopic = t.flow.topics[personalTopics.findIndex(topic => topic === interestTopic)]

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
        <div className="result-chapters">
          {reading?.chapters.map((chapter, index) => (
            <ResultChapter key={index} number={index + 1} title={chapter.subtitle}
              paragraphs={chapter.paragraphs.map((text, id) => ({ id: String(id), text }))} />
          ))}
        </div>
        <ResultChartDisclosure pillars={pillars} calculation={calculation} messages={t}
          locale={locale} showSolarTermAmbiguity={showSolarTermAmbiguity} />
        <PremiumResultPreview copy={t.resultPreview} selectedTopic={selectedTopic} selectedStatus={selectedStatus}
          priceLabel={singleReadingPrice(locale)} />
      </div>
    </section>
  )
}
