/**
 * 语义色调 (Tone) 映射
 *
 * 每个功能域拥有一个专属色：今天=primary、收集箱=coral、目标=grape、
 * 习惯=mint、洞察=sun、设置/指南=sky。
 * 统一从这里取 class，避免页面里出现零散的 color token。
 */
export type Tone = 'primary' | 'coral' | 'grape' | 'mint' | 'sun' | 'sky' | 'slate' | 'destructive';

export interface ToneStyle {
  /** 图标胶囊底色 + 前景色 */
  chip: string;
  /** 实心色块（按钮/进度条） */
  solid: string;
  /** 柔和底色 */
  soft: string;
  /** 柔和背景上的文字色 */
  softText: string;
  /** 边框 */
  border: string;
  /** 渐变（卡片顶部/图标） */
  gradient: string;
  /** 文本色 */
  text: string;
  /** 环形进度色 (SVG stroke) */
  stroke: string;
}

export const TONE: Record<Tone, ToneStyle> = {
  primary: {
    chip: 'bg-primary-soft text-primary-strong',
    solid: 'bg-primary text-white',
    soft: 'bg-primary-soft',
    softText: 'text-primary-strong',
    border: 'border-primary/15',
    gradient: 'from-primary to-grape',
    text: 'text-primary-strong',
    stroke: 'var(--primary)',
  },
  coral: {
    chip: 'bg-coral-soft text-accent-strong',
    solid: 'bg-accent text-white',
    soft: 'bg-coral-soft',
    softText: 'text-accent-strong',
    border: 'border-accent/15',
    gradient: 'from-accent to-sun',
    text: 'text-accent-strong',
    stroke: 'var(--accent)',
  },
  grape: {
    chip: 'bg-grape-soft text-grape-strong',
    solid: 'bg-grape text-white',
    soft: 'bg-grape-soft',
    softText: 'text-grape-strong',
    border: 'border-grape/15',
    gradient: 'from-grape to-sky',
    text: 'text-grape-strong',
    stroke: 'var(--grape)',
  },
  mint: {
    chip: 'bg-mint-soft text-mint-strong',
    solid: 'bg-mint text-white',
    soft: 'bg-mint-soft',
    softText: 'text-mint-strong',
    border: 'border-mint/20',
    gradient: 'from-mint to-sky',
    text: 'text-mint-strong',
    stroke: 'var(--mint)',
  },
  sun: {
    chip: 'bg-sun-soft text-sun-strong',
    solid: 'bg-sun text-white',
    soft: 'bg-sun-soft',
    softText: 'text-sun-strong',
    border: 'border-sun/20',
    gradient: 'from-sun to-accent',
    text: 'text-sun-strong',
    stroke: 'var(--sun)',
  },
  sky: {
    chip: 'bg-sky-soft text-sky-strong',
    solid: 'bg-sky text-white',
    soft: 'bg-sky-soft',
    softText: 'text-sky-strong',
    border: 'border-sky/20',
    gradient: 'from-sky to-primary',
    text: 'text-sky-strong',
    stroke: 'var(--sky)',
  },
  slate: {
    chip: 'bg-muted text-muted-foreground',
    solid: 'bg-foreground text-background',
    soft: 'bg-muted',
    softText: 'text-muted-foreground',
    border: 'border-border',
    gradient: 'from-slate-500 to-slate-700',
    text: 'text-muted-foreground',
    stroke: 'var(--muted-foreground)',
  },
  destructive: {
    chip: 'bg-destructive-soft text-destructive',
    solid: 'bg-destructive text-destructive-foreground',
    soft: 'bg-destructive-soft',
    softText: 'text-destructive',
    border: 'border-destructive/20',
    gradient: 'from-destructive to-accent',
    text: 'text-destructive',
    stroke: 'var(--destructive)',
  },
};