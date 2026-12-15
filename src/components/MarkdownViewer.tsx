import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Film } from 'lucide-react';

interface MarkdownViewerProps {
  content?: string;
}

/** 视频直链（OSS 上传等） */
const DIRECT_VIDEO_RE = /\.(mp4|webm|mov|ogg|m4v)(\?.*)?$/i;

/** 第三方视频平台，由现有的上层 VideoPlayer 接管 */
const EMBED_VIDEO_HOSTS = [
  'bilibili.com/video/',
  'youtube.com/watch',
  'youtu.be/',
  'xiaohongshu.com/explore',
  'xhslink.com',
  'vimeo.com/',
  'zhihu.com/zvideo',
  'douyin.com/video',
  'v.douyin.com',
];

/**
 * remark 兜底插件：CommonMark 的强调分隔符规则要求「后接标点时必须前置空白或标点」，
 * 中文正文里的 `**“时间体感”**` 因此不会被识别为加粗（会原样输出 **）。
 * 这里在文本节点的 AST 层面把残留的 **…** 转成 strong，避免正文出现字面星号。
 */
type AstNode = { type: string; value?: unknown; children?: AstNode[] };

function splitBold(value: string): AstNode[] | null {
  const matcher = /\*\*([^*\n]+?)\*\*/g;
  const parts: AstNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(value)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: value.slice(lastIndex, match.index) });
    }
    parts.push({
      type: 'strong',
      children: [{ type: 'text', value: match[1] }],
    });
    lastIndex = match.index + match[0].length;
  }
  if (parts.length === 0) return null;
  if (lastIndex < value.length) {
    parts.push({ type: 'text', value: value.slice(lastIndex) });
  }
  return parts;
}

function remarkCjkBold() {
  const walk = (node: AstNode) => {
    if (!node.children) return;
    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i];
      if (child.type === 'text' && typeof child.value === 'string') {
        const replaced = splitBold(child.value);
        if (replaced) {
          node.children.splice(i, 1, ...replaced);
          i += replaced.length - 1;
        }
      } else {
        walk(child);
      }
    }
  };
  return (tree: unknown) => {
    walk(tree as AstNode);
  };
}

export function MarkdownViewer({ content }: MarkdownViewerProps) {
  if (!content) return null;

  return (
    <div className="markdown-body min-w-0 break-words text-sm leading-7 text-foreground/90 md:text-[15px] md:leading-8">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkCjkBold]}
        components={{
          h1: ({node, ...props}) => (
            <h1 className="mb-5 mt-2 border-b border-border/70 pb-3 font-display text-2xl font-extrabold tracking-tight text-foreground sm:text-[28px]" {...props} />
          ),
          h2: ({node, ...props}) => (
            <h2 className="mb-3 mt-8 scroll-mt-24 font-display text-xl font-extrabold tracking-tight text-foreground sm:text-[22px]" {...props} />
          ),
          h3: ({node, ...props}) => (
            <h3 className="mb-2 mt-6 scroll-mt-24 font-display text-base font-bold tracking-tight text-foreground sm:text-lg" {...props} />
          ),
          h4: ({node, ...props}) => (
            <h4 className="mb-2 mt-5 scroll-mt-24 font-display text-sm font-bold tracking-tight text-foreground" {...props} />
          ),
          p: ({node, ...props}) => <p className="my-3" {...props} />,
          strong: ({node, ...props}) => <strong className="font-bold text-foreground" {...props} />,
          em: ({node, ...props}) => <em className="italic text-foreground" {...props} />,
          del: ({node, ...props}) => <del className="text-muted-foreground line-through" {...props} />,
          hr: ({node, ...props}) => <hr className="my-7 border-border/70" {...props} />,
          ul: ({node, ...props}) => <ul className="my-3 list-disc space-y-1 pl-5 marker:text-muted-foreground" {...props} />,
          ol: ({node, ...props}) => <ol className="my-3 list-decimal space-y-1 pl-5 marker:font-semibold marker:text-muted-foreground" {...props} />,
          li: ({node, ...props}) => <li className="leading-7 [&>p]:my-0" {...props} />,
          a: ({node, ...props}) => {
            const href = props.href || '';
            
            // 如果是 OSS 上传的直链视频，直接渲染为 HTML5 原生播放器
            if (DIRECT_VIDEO_RE.test(href)) {
              return (
                  <video 
                    src={href} 
                    controls 
                    className="my-4 block max-h-[400px] w-full rounded-xl border border-border bg-foreground/5 object-contain shadow-soft mx-auto"
                    preload="metadata"
                  />
              );
            }

            const isVideo = EMBED_VIDEO_HOSTS.some(host => href.includes(host));
            if (isVideo) {
              return (
                 <span className="mx-1 inline-flex select-none items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-0.5 align-middle text-xs text-muted-foreground" title="已自动提取至最上方专属播放器">
                   <Film className="size-3.5" aria-hidden="true" />
                   视频已装载至上方
                 </span>
              );
            }
             return (
               <a
                 className="font-medium text-primary-strong underline decoration-primary/30 underline-offset-2 transition-colors hover:decoration-primary"
                 target="_blank"
                 rel="noreferrer"
                 {...props}
               />
             );
          },
          img: ({node, ...props}) => {
            const src = typeof props.src === 'string' ? props.src : '';
            // 兼容用户可能错误地用 ![xxx.mp4](url) 的语法嵌入视频
            if (DIRECT_VIDEO_RE.test(src)) {
              return (
                  <video 
                    src={src} 
                    controls 
                    className="my-4 block max-h-[400px] w-full rounded-xl border border-border bg-foreground/5 object-contain shadow-soft mx-auto"
                    preload="metadata"
                  />
              );
            }
            return (
              <img
                loading="lazy"
                alt=""
                className="my-4 mx-auto max-h-[420px] w-full rounded-xl border border-border bg-muted/40 object-contain shadow-soft"
                {...props}
              />
            );
          },
          blockquote: ({node, ...props}) => (
            <blockquote className="my-4 rounded-r-xl border-l-4 border-primary/40 bg-primary-soft/60 px-4 py-2.5 text-muted-foreground" {...props} />
          ),
          pre: ({node, ...props}) => (
            <pre className="my-4 overflow-x-auto rounded-xl border border-border bg-muted/60 p-4 font-mono text-xs leading-6 [&>code]:bg-transparent! [&>code]:p-0! [&>code]:text-xs! [&>code]:text-foreground!" {...props} />
          ),
          code: ({node, ...props}) => (
            <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-primary-strong" {...props} />
          ),
          table: ({node, ...props}) => (
            <div className="my-4 w-full overflow-x-auto rounded-xl border border-border/80">
              <table className="w-full border-collapse text-left text-sm" {...props} />
            </div>
          ),
          thead: ({node, ...props}) => <thead className="bg-muted/60" {...props} />,
          th: ({node, ...props}) => (
            <th className="whitespace-nowrap border-b border-border px-3 py-2 text-xs font-bold text-foreground" {...props} />
          ),
          td: ({node, ...props}) => (
            <td className="border-b border-border/60 px-3 py-2 align-top [tr:last-child_&]:border-b-0" {...props} />
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}