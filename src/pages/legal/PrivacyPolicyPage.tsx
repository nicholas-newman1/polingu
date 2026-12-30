import { SITE_NAME } from '../../constants';
import { ContactLink, LegalLayout, OPERATOR_NAME, Section } from './LegalLayout';

export function PrivacyPolicyPage() {
  return (
    <LegalLayout title="Privacy policy">
      <Section title="Who runs Polingu">
        <p>
          {SITE_NAME} is a Polish learning app run by {OPERATOR_NAME}, an individual. If you have a
          question about your data or want to use any of the rights below, email <ContactLink />.
        </p>
      </Section>

      <Section title="Using Polingu as a guest">
        <p>
          As a guest, your progress and settings stay in your browser on this device and aren&apos;t
          sent to {SITE_NAME}&apos;s servers. The app still loads its built-in lessons and audio
          from them, and Google&apos;s reCAPTCHA checks that requests come from the real app (see
          below).
        </p>
      </Section>

      <Section title="What we store when you sign in">
        <ul>
          <li>
            <strong>Your Google account details:</strong> your name, email address, profile picture
            and Google account ID, which Google shares when you sign in.
          </li>
          <li>
            <strong>Your learning data:</strong> review progress and schedules, settings, and the
            vocabulary, declensions and sentences you add.
          </li>
          <li>
            <strong>Your library:</strong> books and text you upload, audio files you upload, text
            you turn into audio, the transcripts made from them, bookmarks and reading progress.
          </li>
          <li>
            <strong>Usage counts:</strong> how many translations, audio items and other limited
            actions you used today, so the daily limits can work.
          </li>
          <li>
            <strong>Server logs:</strong> records of errors and processing that include your account
            ID. They are kept for about 30 days.
          </li>
        </ul>
        <p>
          {SITE_NAME} has no ads, no analytics and no tracking cookies, and never sells your data.
        </p>
      </Section>

      <Section title="Services that process your data">
        <p>Some features send your content to other companies to work:</p>
        <ul>
          <li>
            <strong>Google</strong> (Firebase and Google Cloud) hosts the app and stores everything
            above, in the United States. Google Cloud Text-to-Speech turns Polish text into audio,
            including what your partner says in a conversation. reCAPTCHA checks requests come from
            the real app and collects information about your device and browser to do so, under
            Google&apos;s{' '}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
              privacy policy
            </a>
            . Fonts are loaded from Google Fonts.
          </li>
          <li>
            <strong>DeepL</strong> translates the words and phrases you tap or type, together with
            the text around them (up to a few paragraphs from a card, book or transcript) for
            context. {SITE_NAME} uses DeepL&apos;s free API, under which DeepL may store that text
            and use it to improve its services. Don&apos;t translate personal information.
          </li>
          <li>
            <strong>OpenAI</strong> transcribes audio you upload and audio made from your text, to
            show the words in time with the audio. It also estimates the difficulty level of example
            sentences you add to your own vocabulary, and explains a word or short phrase when you
            ask for more about it, given the sentence it is in. {SITE_NAME} keeps those explanations
            without your account or the sentence, so the same question is answered again without
            asking OpenAI. In a conversation, it receives the situation you pick or describe, your
            level, the forms you use about yourself, recordings of what you say, phrases you ask
            for, the conversation so far and a few words you&apos;ve been reviewing, to write down
            your speech, answer it and make the recap. {SITE_NAME} keeps neither the recordings nor
            the conversation, only the sentences you save. OpenAI doesn&apos;t use this data to
            train its models and may keep it for up to 30 days to monitor for abuse.
          </li>
          <li>
            <strong>Sentry</strong> receives a report when the app hits an error, so it can be
            fixed: the error and where in the code it happened, your browser and device type, the
            page you were on and the app&apos;s recent steps before the error, such as pages opened
            and requests made, whose addresses can include your account ID. It doesn&apos;t receive
            your name, email address or what you typed, and reports are deleted after 30 days.
          </li>
        </ul>
      </Section>

      <Section title="On your device">
        <p>
          The app keeps copies of your data, books and audio in your browser&apos;s storage so it
          works offline, and remembers preferences such as the colour theme. If you say your answers
          aloud when reviewing sentences, those recordings never leave your device, and are gone
          when you move on to the next card. Signing out removes your progress and cards from the
          device. To remove everything, including cached books and audio, clear this site&apos;s
          data in your browser settings.
        </p>
      </Section>

      <Section title="How long we keep it">
        <p>
          Your data is kept while you have an account. When your account is deleted, everything
          above is removed from {SITE_NAME}&apos;s database and storage straight away. Backup copies
          are erased within 4 weeks, and server logs within about 30 days.
        </p>
      </Section>

      <Section title="Your choices and rights">
        <ul>
          <li>
            <strong>Get a copy of your data:</strong> email <ContactLink /> and you&apos;ll get a
            file with everything stored about you. Your uploaded files can be opened in your
            library.
          </li>
          <li>
            <strong>Correct it:</strong> edit your cards and settings in the app at any time.
          </li>
          <li>
            <strong>Delete it:</strong> email <ContactLink /> to have your account and all of its
            data deleted. You can delete single books and audio items from your library yourself.
          </li>
        </ul>
        <p>
          Send requests from the email address of your {SITE_NAME} account, so we know they come
          from you. They are answered within 30 days. For anything else, including questions or
          complaints about how your data is handled, email the same address. You can also contact
          the data protection authority where you live.
        </p>
      </Section>

      <Section title="Children">
        <p>
          {SITE_NAME} is not meant for children under 13, and you need to be old enough to have your
          own Google account to sign in.
        </p>
      </Section>

      <Section title="Changes to this policy">
        <p>
          If this policy changes, the date at the top changes too. Significant changes will be
          announced in the app before they take effect.
        </p>
      </Section>
    </LegalLayout>
  );
}
