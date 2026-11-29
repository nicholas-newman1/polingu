import { Link as RouterLink } from 'react-router-dom';
import { SITE_NAME } from '../../constants';
import { ContactLink, LegalLayout, OPERATOR_NAME, Section } from './LegalLayout';

export function TermsPage() {
  return (
    <LegalLayout title="Terms of use">
      <Section title="Agreeing to these terms">
        <p>
          {SITE_NAME} is run by {OPERATOR_NAME}. By using it you agree to these terms and to how
          your data is handled as described in the{' '}
          <RouterLink to="/privacy">privacy policy</RouterLink>. If you don&apos;t agree, please
          don&apos;t use the app.
        </p>
      </Section>

      <Section title="The service">
        <p>
          {SITE_NAME} is free. Features may change, have daily limits, or be paused for a while, for
          example to stop abuse or unexpected costs. The app may also be discontinued; if that
          happens, you&apos;ll be given time to download your data first where possible.
        </p>
      </Section>

      <Section title="Your account">
        <p>
          You sign in with your Google account and are responsible for what happens under it. To
          delete your account, email <ContactLink /> from its email address.
        </p>
      </Section>

      <Section title="Your content">
        <p>
          The books, audio, text and cards you add stay yours. You allow {SITE_NAME} to store and
          process them only to provide the app&apos;s features, including sending them to the
          services listed in the privacy policy. Your library is private to you.
        </p>
        <p>Only add content you have the right to use, and nothing illegal, hateful or harmful.</p>
      </Section>

      <Section title="Fair use">
        <p>Please don&apos;t:</p>
        <ul>
          <li>use scripts, bots or other automated means to access the app;</li>
          <li>try to get around daily limits, security measures or other users&apos; privacy;</li>
          <li>use the app in a way meant to disrupt it or run up its costs.</li>
        </ul>
        <p>Accounts that do may be suspended or deleted.</p>
      </Section>

      <Section title="Accuracy">
        <p>
          {SITE_NAME} is a learning aid. Its built-in lessons and example sentences were written
          with the help of AI, and translations, transcripts and audio are machine-generated, so any
          of them may contain mistakes. Don&apos;t rely on them where accuracy matters.
        </p>
      </Section>

      <Section title="No warranty">
        <p>
          The app is provided as is, without warranties of any kind. To the extent the law allows,{' '}
          {OPERATOR_NAME} is not liable for any loss arising from your use of it, including lost
          progress or data. Nothing in these terms limits rights you have under the law that
          can&apos;t be waived.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          These terms may change. The date at the top shows the latest version, and significant
          changes will be announced in the app before they take effect.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions about these terms: <ContactLink />.
        </p>
      </Section>
    </LegalLayout>
  );
}
