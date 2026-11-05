# 题库 ID 对照 (qbank-1.0.0)

稳定选项 ID = `<题号小写>.<英文键>`；中文仅作显示。通用出口：`write_own` 自己写（answered，原话保存在 Answer.value.text）、`not_sure` 记不清/不适用（skipped）、`later` 稍后再填（skipped）。

| 题号 | 字段 | 核心 | 多选 | 选项 ID → 显示 |
|---|---|---|---|---|
| Q01 | `occasion` | 是 |  | `q01.birthday` 生日<br>`q01.anniversary` 纪念日<br>`q01.confession` 表白<br>`q01.graduation_reunion` 毕业或重逢<br>`q01.no_reason` 没有特别原因 |
| Q02 | `time_scope` |  |  | `q02.first_met` 初识时<br>`q02.just_together` 刚在一起<br>`q02.last_year` 最近一年<br>`q02.all_along` 从认识到现在<br>`q02.one_day` 某一个特别的日子 |
| Q03 | `relationship_context` | 是 |  | `q03.same_school` 同校<br>`q03.same_city` 同城<br>`q03.long_distance` 异地<br>`q03.live_together` 经常一起生活<br>`q03.no_label` 暂时不想标注 |
| Q04 | `capture_mode` | 是 |  | `q04.questions` 回答几个问题<br>`q04.photo` 挑几张照片<br>`q04.text` 粘贴写好的文字<br>`q04.mixed` 混合使用 |
| Q05 | `duration_preference` | 是 |  | `q05.trial_2_3` 先看 2–3 分钟试玩<br>`q05.about_8` 约 8 分钟<br>`q05.about_12` 约 12 分钟<br>`q05.recommend` 由你推荐 |
| Q06 | `meeting_setting` | 是 |  | `q06.campus` 教室或校园<br>`q06.party` 朋友聚会<br>`q06.online` 网上认识<br>`q06.work_event` 工作或活动<br>`q06.street` 路上偶遇 |
| Q07 | `first_impression` |  |  | `q07.smiley` 爱笑<br>`q07.serious` 认真<br>`q07.cool` 有点酷<br>`q07.talkative` 特别会说话<br>`q07.quiet_fun` 安静但很有趣 |
| Q08 | `first_connection` |  |  | `q08.do_together` 一起做事<br>`q08.borrow` 借东西<br>`q08.share_food` 分享吃的<br>`q08.chat` 聊天<br>`q08.helped` 帮过一次忙 |
| Q09 | `special_moment` |  |  | `q09.focused` 认真做事<br>`q09.caring` 照顾别人<br>`q09.made_me_laugh` 突然逗笑我<br>`q09.remembered` 记住了我的小事<br>`q09.stayed` 愿意陪我 |
| Q10 | `memory_atmosphere` |  |  | `q10.sunny` 晴天白昼<br>`q10.dusk` 傍晚<br>`q10.rainy` 雨天<br>`q10.night_lights` 夜晚灯光<br>`q10.any_pretty` 不记得，按好看安排 |
| Q11 | `cute_trait` | 是 |  | `q11.smile` 笑起来<br>`q11.serious` 认真起来<br>`q11.proud` 小小得意<br>`q11.soft_heart` 嘴硬心软<br>`q11.clumsy` 笨拙但努力 |
| Q12 | `appearance_reference` |  |  | `q12.now` 现在<br>`q12.first_met` 刚认识时<br>`q12.a_date` 某次约会<br>`q12.fav_photo` 一张最喜欢的照片里<br>`q12.manual` 手动搭配 |
| Q13 | `recognition_features` |  | ≤3 | `q13.hair` 发型<br>`q13.glasses` 眼镜<br>`q13.clothes_color` 衣服颜色<br>`q13.hat_accessory` 帽子或配饰<br>`q13.bag` 标志性小包 |
| Q14 | `habit` |  |  | `q14.same_food` 固定点同一种吃的<br>`q14.collect` 喜欢收集小物<br>`q14.walk_speed` 走路很快或很慢<br>`q14.hum` 经常哼歌<br>`q14.catchphrase` 有独特口头禅 |
| Q15 | `expression_tone` |  |  | `q15.gentle` 温柔描述<br>`q15.tease` 轻轻开玩笑<br>`q15.gesture` 用小动作表现<br>`q15.quote` 放一句原话<br>`q15.show` 少说，让画面表达 |
| Q16 | `memory_objects` |  | ≤3 | `q16.snack` 饮料或零食<br>`q16.book` 书本或文具<br>`q16.plush` 玩偶<br>`q16.ticket` 票根<br>`q16.clothing` 一件衣服 |
| Q17 | `shared_activities` | 是 | ≤3 | `q17.eat_walk` 吃饭散步<br>`q17.study_work` 自习工作<br>`q17.game_movie` 打游戏看电影<br>`q17.call` 通话聊天<br>`q17.cook_home` 做饭待在家 |
| Q18 | `inside_reference` |  |  | `q18.phrase` 一句话<br>`q18.nickname` 一个昵称<br>`q18.promise` 一个小约定<br>`q18.funny` 一件好笑的事<br>`q18.none` 暂时没有 |
| Q19 | `care_memory_type` |  |  | `q19.listen` 听我说话<br>`q19.fix` 帮我解决小事<br>`q19.remember` 记得我的偏好<br>`q19.company` 陪我待着<br>`q19.surprise` 准备惊喜 |
| Q20 | `cast_preference` |  |  | `q20.just_us` 只有我们<br>`q20.one_friend` 一位共同朋友<br>`q20.two_friends` 两位朋友<br>`q20.pet_prop` 宠物作普通道具<br>`q20.no_cast` 先不要配角 |
| Q21 | `highlight_episode` |  |  | `q21.campus_day` 校园里的一天<br>`q21.first_date` 第一次约会<br>`q21.trip` 一次旅行<br>`q21.reunion` 一次重逢<br>`q21.ordinary_day` 平凡但开心的一天 |
| Q22 | `memory_anchor_type` |  |  | `q22.place` 一个地点<br>`q22.words` 一句话<br>`q22.action` 一个动作<br>`q22.thing` 一件东西<br>`q22.photo` 一张照片 |
| Q23 | `small_precious_event` |  |  | `q23.waited` 等我<br>`q23.brought_food` 带吃的<br>`q23.umbrella` 撑伞<br>`q23.rushed_together` 一起赶路<br>`q23.finished_together` 一起完成某件事 |
| Q24 | `ordering_preference` |  |  | `q24.by_time` 按时间<br>`q24.by_place` 按地点<br>`q24.light_to_moving` 先轻松后感动<br>`q24.best_last` 把最重要的放最后<br>`q24.manual` 我自己拖动 |
| Q25 | `recognition_peak` |  |  | `q25.see_character` 见到角色时<br>`q25.enter_scene` 进入场景时<br>`q25.see_object` 看见物件时<br>`q25.hear_words` 听到那句话时<br>`q25.read_ending` 读到结尾时 |
| Q26 | `tone` |  |  | `q26.gentle_story` 温柔小故事<br>`q26.funny` 轻松搞笑<br>`q26.sweet_adventure` 甜甜冒险<br>`q26.quiet` 安静回忆<br>`q26.party` 热闹庆祝 |
| Q27 | `interaction_preference` |  |  | `q27.walk_look` 走走看看<br>`q27.quiz` 轻松问答<br>`q27.find_object` 找纪念物<br>`q27.puzzle` 简单照片拼图<br>`q27.minimal` 尽量少操作 |
| Q28 | `ending_intent` | 是 |  | `q28.thanks` 谢谢你<br>`q28.like_you_now` 喜欢现在的你<br>`q28.future` 期待以后<br>`q28.im_here` 辛苦了我在<br>`q28.happy_today` 祝你今天开心 |
| Q29 | `excluded_content` |  | 不限 | `q29.real_name` 真实姓名<br>`q29.awkward_photo` 让人尴尬的照片<br>`q29.looks_joke` 外貌玩笑<br>`q29.sad_past` 难过的往事<br>`q29.public_share` 公开展示或分享 |
| Q30 | `delivery_context` |  |  | `q30.in_person` 当面一起玩<br>`q30.video_call` 视频通话时玩<br>`q30.send_alone` 发给对方独自打开<br>`q30.later` 某天再送<br>`q30.save_draft` 先保存草稿 |
