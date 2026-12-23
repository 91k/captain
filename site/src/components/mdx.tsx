import defaults from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';
import { ModelTable } from './ModelTable';

export const components = { ...defaults, img: (props) => <img loading="lazy" {...props} />, ModelTable } satisfies MDXComponents;
