import icon from '../assets/logo-icon.png'
import wordmark from '../assets/wordmark.png'
import wordmarkDark from '../assets/wordmark-dark.png'

/** The LearnNest logo, with a light-text wordmark in dark mode. */
export function Brand() {
  return (
    <span className="brand">
      <img className="brand-mark" src={icon} alt="" />
      <picture>
        <source srcSet={wordmarkDark} media="(prefers-color-scheme: dark)" />
        <img className="brand-word" src={wordmark} alt="LearnNest" width="564" height="92" />
      </picture>
      <span>Content</span>
    </span>
  )
}
