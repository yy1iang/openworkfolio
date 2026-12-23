import {empty, uid} from './model.js?v=2.2.10';

export function sample(zh) {
  const cv = empty();
  const t = (en,cn) => zh ? cn : en;
  Object.assign(cv.basics, {
    name:t('Alex Chen','陈思远'), title:t('Senior Product Designer','高级产品设计师'),
    location:t('Shanghai, China','上海'), email:'alex@example.com', website:'alex.example.com',
    summary:t('Product designer with 7 years of experience building tools for small businesses. I turn complex workflows into clear, accessible experiences, from the first research interview to the final prototype.',
    '拥有七年企业服务产品设计经验，专注于将复杂的业务流程转化为清晰易用的界面。擅长用户研究、交互设计与跨团队协作，推动产品从概念验证到落地。')
  });
  function add(type,en,cn,items) { cv.sections.push({type,id:uid(),title:t(en,cn),items}); }
  add('experience','Experience','工作经历',[
    {position:cv.basics.title,company:t('Fieldwork Studio','原野设计工作室'),location:t('Shanghai','上海'),start:'2022',end:t('Present','至今'),
      highlights:t('- Redesigned onboarding after 24 customer interviews, increasing first-week activation by **32%**.\n- Partnered with engineering to launch a shared design system across six products.\n- Coached four designers and introduced weekly accessibility reviews.',
      '- 访谈 24 位企业用户，重新设计新手引导流程，首周激活率提升 **32%**。\n- 与研发团队共建设计系统，在六款产品中落地统一的交互规范。\n- 指导四名设计师，建立每周无障碍设计评审机制。')},
    {position:t('Product Designer','产品设计师'),company:t('Paperplane','纸飞机科技'),location:t('Hangzhou','杭州'),start:'2019',end:'2022',
      highlights:t('- Simplified the checkout flow for 80,000 monthly shoppers, reducing cart abandonment by 18%.\n- Built and tested mobile prototypes with customers in three markets.',
      '- 简化八万名月活用户的结账流程，购物车放弃率下降 18%。\n- 面向三个区域市场的用户开展移动端原型测试。')}
  ]);
  add('projects','Selected projects','项目经历',[{name:t('Wayfinder','城市向导'),role:t('Design lead','设计负责人'),start:'2024',end:'2025',
    description:t('Created a multilingual transit planner with step-free routes. Piloted the service with 12 local community groups and shipped improvements based on field visits.',
    '为行动不便的乘客设计多语言出行规划工具，提供无障碍路线。与十二个社区组织合作试点，并根据实地反馈持续改进。')}]);
  add('education','Education','教育背景',[{major:t('Visual Communication','视觉传达设计'),degree:t('BFA','学士'),institution:t('School of Design','设计学院'),start:'2015',end:'2019'}]);
  add('skills','Skills','专业技能',[{name:t('Practice','设计方法'),keywords:t('User research, prototyping, design systems, accessibility','用户研究, 交互原型, 设计系统, 无障碍设计').split(', ')},{name:t('Tools','工具'),keywords:['Figma','Illustrator','HTML','CSS']}]);
  return cv;
}
