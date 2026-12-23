import { docRoute, type Props } from '@/components/Doc';

const route = docRoute('zh-cn');

export const dynamicParams = false;
export const generateStaticParams = route.params;
export const generateMetadata = (props: Props) => route.metadata(props);
export default route.Page;
